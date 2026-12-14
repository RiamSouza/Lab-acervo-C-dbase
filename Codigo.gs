/**
 * BACKEND DO LABORATÓRIO DE FÍSICA  (versão com autenticação no servidor)
 * Cole este código em: Google Sheets -> Extensões -> Apps Script
 *
 * ============================================================
 * ANTES DE PUBLICAR (obrigatório): configurar a chave mestra
 * ============================================================
 * A chave mestra NÃO fica mais no código. Configure assim:
 *   Apps Script -> ícone de engrenagem (Configurações do projeto)
 *   -> "Propriedades do script" -> Adicionar propriedade
 *   Nome:  CHAVE_MESTRE_LAB
 *   Valor: a chave que só os responsáveis conhecem
 * Sem essa propriedade, cadastro de professor e inventário ficam bloqueados
 * (o sistema falha "fechado", de propósito).
 *
 * ============================================================
 * COMO A SEGURANÇA FUNCIONA
 * ============================================================
 * - Leitura pública: Experimentos (sem manual_url), Avisos, Categorias, Config.
 * - Escrita pública: SOMENTE enviar relato de problema (com limite de envios).
 * - Todo o resto exige token de sessão, que o servidor entrega apenas após
 *   conferir ID e senha do professor. O token vale por 6 horas.
 * - Relatos e manual_url só são devolvidos a quem tem token válido.
 * - Cadastro de professor e iniciar inventário exigem também a chave mestra.
 * - Erros repetidos de senha/chave bloqueiam novas tentativas por 15 minutos.
 * - Todas as gravações usam trava (LockService), validam tamanho/formato dos
 *   campos e gravam como TEXTO (evita fórmulas injetadas como "=...").
 * - Datas são geradas pelo servidor (não confia no relógio do navegador).
 *
 * Estrutura esperada das abas:
 * Aba de Experimentos (colunas A-I, cabeçalho na linha 1):
 *   EXPERIMENTO | CATEGORIA | LOCALIZAÇÃO | COMPONENTE | status | imagem_url | manual_url | roteiro_url | patrimonio
 *   (uma linha por UNIDADE FÍSICA)
 * Aba "Avisos": autor | texto | data
 * Aba "Relatos": experimento_linha | descricao | data
 * Aba "Professores": id | nome | senha_hash   (hash gerado automaticamente)
 * Aba "Categorias": nome | cor
 * Aba "Configuracoes": chave | valor  (linha 2: modo_inventario | inativo)
 */

const ABA_EXPERIMENTOS = "Base de Dados";
const ABA_AVISOS = "Avisos";
const ABA_RELATOS = "Relatos";
const ABA_PROFESSORES = "Professores";
const ABA_CATEGORIAS = "Categorias";
const ABA_CONFIG = "Configuracoes";

const DURACAO_SESSAO_S = 6 * 60 * 60;   // 6 h (máximo do CacheService)
const MAX_FALHAS = 5;                   // tentativas erradas antes de bloquear
const MAX_FALHAS_LOGIN_GLOBAL = 40;     // limite somando todos os IDs
const BLOQUEIO_S = 15 * 60;             // 15 min
const MAX_RELATOS_JANELA = 20;          // relatos públicos por janela
const JANELA_RELATOS_S = 10 * 60;
const STATUS_VALIDOS = ['Ativo', 'Em Reparo', 'Com Defeito', 'Desativado'];

// ---------------------------------------------------------------
// ENTRADA: GET (leitura pública)
// ---------------------------------------------------------------
function doGet(e) {
  try {
    const tipo = e.parameter.tipo;
    if (tipo === 'Relatos') {
      return resposta({ erro: 'Relatos exigem login de professor.', codigo: 'SESSAO' });
    }
    if (!['Experimentos', 'Avisos', 'Categorias', 'Config'].includes(tipo)) {
      return resposta({ erro: 'tipo inválido' });
    }

    // Config nunca usa cache - precisa refletir mudanças na hora
    if (tipo === 'Config') return resposta(lerConfig());

    const cache = CacheService.getScriptCache();
    const chaveCache = 'dados_' + tipo;

    // "forcar=1" ignora o cache, mas no máximo 1 vez a cada 10 s (evita abuso de cota)
    let forcar = e.parameter.forcar === '1';
    if (forcar) {
      if (cache.get('forcar_' + tipo)) forcar = false;
      else cache.put('forcar_' + tipo, '1', 10);
    }

    const emCache = forcar ? null : cache.get(chaveCache);
    if (emCache) {
      return ContentService.createTextOutput(emCache).setMimeType(ContentService.MimeType.JSON);
    }

    let dados;
    if (tipo === 'Experimentos') dados = lerExperimentos(false); // público: sem manual_url
    if (tipo === 'Avisos') dados = lerAvisos();
    if (tipo === 'Categorias') dados = lerCategorias();

    const textoJson = JSON.stringify(dados);
    guardarEmCache(chaveCache, textoJson, 60);
    return ContentService.createTextOutput(textoJson).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return resposta({ erro: err.message });
  }
}

// ---------------------------------------------------------------
// ENTRADA: POST
// ---------------------------------------------------------------
// Ações permitidas SEM token (todas com proteção própria):
const ACOES_PUBLICAS = {
  'Relatos:adicionar': true,     // qualquer estudante pode relatar defeito (com limite)
  'Professores:login': true,     // gera o token
  'Professores:cadastrar': true  // exige chave mestra
};

// Camada externa: nenhum erro escapa. Se algo falhar fora do tratamento interno,
// o site recebe a mensagem (em vez de "Failed to fetch") e o erro fica em Execuções.
function doPost(e) {
  try {
    return doPostInterno(e);
  } catch (err) {
    console.error('doPost falhou: ' + (err && err.stack ? err.stack : err));
    return resposta({ erro: 'Erro interno: ' + (err && err.message ? err.message : String(err)) });
  }
}

function doPostInterno(e) {
  let lock = null;
  try {
    if (!e || !e.postData || !e.postData.contents) throw new Error('Requisição vazia.');
    if (e.postData.contents.length > 20000) throw new Error('Requisição grande demais.');
    const body = JSON.parse(e.postData.contents);
    const tipo = String(body.tipo || '');
    const acao = String(body.acao || '');
    console.log('doPost recebido: ' + tipo + ':' + acao);
    if (!['Experimentos', 'Avisos', 'Relatos', 'Professores', 'Categorias', 'Config'].includes(tipo)) {
      throw new Error('tipo inválido');
    }
    body.dados = body.dados || {};

    // 1) Autenticação: tudo que não está na lista pública exige sessão válida
    let sessao = null;
    if (!ACOES_PUBLICAS[tipo + ':' + acao]) {
      sessao = exigirSessao(body.token);
      console.log('sessao valida');
    }

    // 2) Trava: uma gravação por vez (evita corrida entre dois usuários)
    lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) throw new Error('Sistema ocupado. Tente de novo em instantes.');
    console.log('trava obtida');

    let resultado;
    if (acao === 'ler') {
      resultado = lerProtegido(tipo);                 // leitura completa (professor)
    } else if (tipo === 'Experimentos') resultado = gravarExperimento(body);
    else if (tipo === 'Avisos') resultado = gravarAviso(body, sessao);
    else if (tipo === 'Relatos') resultado = gravarRelato(body);
    else if (tipo === 'Professores') resultado = gravarProfessor(body);
    else if (tipo === 'Categorias') resultado = gravarCategoria(body);
    else if (tipo === 'Config') resultado = gravarConfig(body);

    if (acao !== 'ler') {
      const cache = CacheService.getScriptCache();
      cache.remove('dados_' + tipo);
    }
    if (acao !== 'ler') SpreadsheetApp.flush(); // força a gravação agora: erro tardio do Sheets volta como mensagem
    console.log('fim: ' + tipo + ':' + acao);
    return resposta(resultado === undefined ? { erro: 'ação inválida' } : resultado);
  } catch (err) {
    return resposta({ erro: err.message, codigo: err.codigo || '' });
  } finally {
    if (lock) { try { lock.releaseLock(); } catch (x) {} }
  }
}

function lerProtegido(tipo) {
  if (tipo === 'Experimentos') return lerExperimentos(true); // inclui manual_url
  if (tipo === 'Relatos') return lerRelatos();
  throw new Error('Leitura não disponível para ' + tipo);
}

// ---------------------------------------------------------------
// SESSÃO, CHAVE MESTRA E LIMITES DE TENTATIVA
// ---------------------------------------------------------------
function criarSessao(id, nome) {
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('sess_' + gerarHash(token), JSON.stringify({ id: id, nome: nome }), DURACAO_SESSAO_S);
  return token;
}

function exigirSessao(token) {
  const falha = function () {
    const e = new Error('Sessão inválida ou expirada. Entre novamente como professor.');
    e.codigo = 'SESSAO';
    return e;
  };
  if (!token || typeof token !== 'string' || token.length < 40 || token.length > 200) throw falha();
  const guardada = CacheService.getScriptCache().get('sess_' + gerarHash(token));
  if (!guardada) throw falha();
  return JSON.parse(guardada);
}

function encerrarSessao(token) {
  if (token && typeof token === 'string') {
    CacheService.getScriptCache().remove('sess_' + gerarHash(token));
  }
}

function chaveMestra() {
  const k = PropertiesService.getScriptProperties().getProperty('CHAVE_MESTRE_LAB');
  if (!k) throw new Error('Chave mestra não configurada no servidor. Veja as instruções no topo do Codigo.gs.');
  return k;
}

function textosIguais(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function exigirChaveMestra(chaveDigitada) {
  verificarBloqueio('chave', MAX_FALHAS);
  if (!textosIguais(chaveDigitada || '', chaveMestra())) {
    registrarFalha('chave');
    throw new Error('Chave mestra incorreta.');
  }
  limparFalhas('chave');
}

function verificarBloqueio(nome, maximo) {
  const n = parseInt(CacheService.getScriptCache().get('falhas_' + nome) || '0', 10);
  if (n >= maximo) throw new Error('Muitas tentativas incorretas. Aguarde 15 minutos e tente de novo.');
}
function registrarFalha(nome) {
  const cache = CacheService.getScriptCache();
  const n = parseInt(cache.get('falhas_' + nome) || '0', 10) + 1;
  cache.put('falhas_' + nome, String(n), BLOQUEIO_S);
}
function limparFalhas(nome) {
  CacheService.getScriptCache().remove('falhas_' + nome);
}

// ---------------------------------------------------------------
// VALIDAÇÃO E GRAVAÇÃO SEGURA
// ---------------------------------------------------------------
function texto(v, max, rotulo, obrigatorio) {
  const s = String(v == null ? '' : v).trim();
  if (obrigatorio && !s) throw new Error(rotulo + ' é obrigatório.');
  if (s.length > max) throw new Error(rotulo + ' muito longo (máximo ' + max + ' caracteres).');
  return s;
}

function url(v, rotulo) {
  const s = texto(v, 500, rotulo || 'Link');
  if (s && !/^https?:\/\/[^\s"'<>]+$/i.test(s)) {
    throw new Error((rotulo || 'Link') + ' inválido: use um endereço começando com http:// ou https://');
  }
  return s;
}

function numeroDeLinha(sheet, n) {
  const x = Number(n);
  if (!Number.isInteger(x) || x < 2 || x > sheet.getLastRow()) throw new Error('Linha inválida.');
  return x;
}

function listaDeLinhas(sheet, arr) {
  if (!Array.isArray(arr) || arr.length === 0 || arr.length > 500) throw new Error('Lista de linhas inválida.');
  const unicas = [];
  arr.forEach(function (n) {
    const x = numeroDeLinha(sheet, n);
    if (unicas.indexOf(x) === -1) unicas.push(x);
  });
  return unicas;
}

// Grava como TEXTO (formato "@"): "=1+1" vira texto, não fórmula; "22/10/2026" não vira Date.
function gravarBloco(sheet, linha, coluna, matriz) {
  // Defesa extra contra injeção de fórmula: texto que começa com = + - @ (ou tab/enter)
  // ganha um espaço na frente, então a planilha nunca o interpreta como fórmula.
  matriz = matriz.map(function (l) {
    return l.map(function (v) {
      return (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) ? ' ' + v : v;
    });
  });
  console.log('gravando: aba=' + sheet.getName() + ' linha=' + linha + ' coluna=' + coluna + ' linhas=' + matriz.length);
  const fim = linha + matriz.length - 1;
  if (fim > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), fim - sheet.getMaxRows());
  const faixa = sheet.getRange(linha, coluna, matriz.length, matriz[0].length);
  // Não mexe no formato das células (a planilha tem colunas "com tipo", que recusam isso):
  // grava direto, como o código original fazia. A defesa contra fórmulas é o espaço inicial acima.
  faixa.setValues(matriz);
}

function planilha(nome) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(nome);
  if (!sheet) throw new Error('Aba não encontrada: ' + nome);
  return sheet;
}

function dataDeHoje() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy');
}

// Planilhas convertem "18/08/2026" em Date; o JSON então sairia como ISO feio.
function celulaParaTexto(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd/MM/yyyy');
  return v;
}

function guardarEmCache(chave, valor, segundos) {
  try { CacheService.getScriptCache().put(chave, valor, segundos); } catch (e) { /* >100 KB: ignora */ }
}

// ---------------------------------------------------------------
// LEITURA
// ---------------------------------------------------------------
function lerExperimentos(incluirManual) {
  const sheet = planilha(ABA_EXPERIMENTOS);
  const dados = sheet.getDataRange().getValues();
  const linhas = [];
  for (let i = 1; i < dados.length; i++) {
    const [nome, area, localizacao, componentes, status, imagem_url, manual_url, roteiro_url, patrimonio] = dados[i];
    if (!nome) continue;
    linhas.push({
      linha: i + 1, nome, area: String(area || '').trim(), localizacao, componentes,
      status: status || 'Ativo', imagem_url: imagem_url || '',
      manual_url: incluirManual ? (manual_url || '') : '',
      roteiro_url: roteiro_url || '', patrimonio: String(patrimonio || '').trim()
    });
  }
  return linhas;
}

function lerAvisos() {
  const dados = planilha(ABA_AVISOS).getDataRange().getValues();
  const linhas = [];
  for (let i = 1; i < dados.length; i++) {
    const [autor, texto, data] = dados[i];
    if (!autor && !texto) continue;
    linhas.push({ linha: i + 1, autor, texto, data: celulaParaTexto(data) });
  }
  return linhas.reverse();
}

function lerRelatos() {
  const dados = planilha(ABA_RELATOS).getDataRange().getValues();
  const linhas = [];
  for (let i = 1; i < dados.length; i++) {
    const [experimento_linha, descricao, data] = dados[i];
    if (!descricao) continue;
    linhas.push({ linha: i + 1, experimento_linha, descricao, data: celulaParaTexto(data) });
  }
  return linhas.reverse();
}

function lerCategorias() {
  const dados = planilha(ABA_CATEGORIAS).getDataRange().getValues();
  const linhas = [];
  for (let i = 1; i < dados.length; i++) {
    const nome = String(dados[i][0] || '').trim();
    const cor = String(dados[i][1] || '').trim();
    if (!nome) continue;
    linhas.push({ linha: i + 1, nome, cor: /^#[0-9a-fA-F]{6}$/.test(cor) ? cor : '#7f8c8d' });
  }
  return linhas;
}

function lerConfig() {
  const dados = planilha(ABA_CONFIG).getDataRange().getValues();
  const config = { modo_inventario: 'inativo', ultimo_inventario_data: '' };
  for (let i = 1; i < dados.length; i++) {
    const chave = String(dados[i][0] || '').trim();
    const bruto = celulaParaTexto(dados[i][1]);
    const valor = String(bruto == null ? '' : bruto).trim();
    if (chave === 'modo_inventario') config.modo_inventario = valor || 'inativo';
    if (chave === 'ultimo_inventario_data') config.ultimo_inventario_data = valor;
  }
  return config;
}

// ---------------------------------------------------------------
// GRAVAÇÃO: EXPERIMENTOS (exige sessão)
// ---------------------------------------------------------------
function camposDoExperimento(d) {
  return {
    nome: texto(d.nome, 120, 'Nome', true),
    area: texto(d.area, 60, 'Área'),
    localizacao: texto(d.localizacao, 150, 'Localização'),
    componentes: texto(d.componentes, 500, 'Componentes'),
    imagem_url: url(d.imagem_url, 'Link da imagem'),
    manual_url: url(d.manual_url, 'Link do manual'),
    roteiro_url: url(d.roteiro_url, 'Link do roteiro'),
    patrimonio: texto(d.patrimonio, 40, 'Patrimônio')
  };
}

function gravarExperimento(body) {
  const sheet = planilha(ABA_EXPERIMENTOS);
  const d = body.dados;

  if (body.acao === 'adicionar') {
    const c = camposDoExperimento(d);
    const qtd = Math.min(200, Math.max(1, parseInt(d.quantidade, 10) || 1));
    const linhas = [];
    for (let i = 0; i < qtd; i++) {
      linhas.push([c.nome, c.area, c.localizacao, c.componentes, 'Ativo',
                   c.imagem_url, c.manual_url, c.roteiro_url, qtd === 1 ? c.patrimonio : '']);
    }
    gravarBloco(sheet, sheet.getLastRow() + 1, 1, linhas);
    return { ok: true };
  }
  if (body.acao === 'editar') {
    const n = numeroDeLinha(sheet, d.linha);
    const c = camposDoExperimento(d);
    const status = d.status || 'Ativo';
    if (STATUS_VALIDOS.indexOf(status) === -1) throw new Error('Status inválido.');
    gravarBloco(sheet, n, 1, [[c.nome, c.area, c.localizacao, c.componentes, status,
                               c.imagem_url, c.manual_url, c.roteiro_url, c.patrimonio]]);
    return { ok: true };
  }
  if (body.acao === 'editarGrupo') {
    // aplica os campos compartilhados a todas as unidades do grupo,
    // preservando status e patrimônio individuais de cada linha
    const lista = listaDeLinhas(sheet, d.linhas);
    const c = camposDoExperimento(d);
    lista.forEach(function (n) {
      gravarBloco(sheet, n, 1, [[c.nome, c.area, c.localizacao, c.componentes]]);
      gravarBloco(sheet, n, 6, [[c.imagem_url, c.manual_url, c.roteiro_url]]);
    });
    return { ok: true };
  }
  if (body.acao === 'mudarStatus') {
    const n = numeroDeLinha(sheet, d.linha);
    if (STATUS_VALIDOS.indexOf(d.status) === -1) throw new Error('Status inválido.');
    gravarBloco(sheet, n, 5, [[d.status]]);
    return { ok: true };
  }
  if (body.acao === 'remover') {
    sheet.deleteRow(numeroDeLinha(sheet, d.linha));
    return { ok: true };
  }
  if (body.acao === 'removerGrupo') {
    // remove de baixo pra cima, pra não bagunçar os índices das linhas
    listaDeLinhas(sheet, d.linhas).sort(function (a, b) { return b - a; })
      .forEach(function (n) { sheet.deleteRow(n); });
    return { ok: true };
  }
}

// ---------------------------------------------------------------
// GRAVAÇÃO: AVISOS (exige sessão)
// ---------------------------------------------------------------
function gravarAviso(body, sessao) {
  const sheet = planilha(ABA_AVISOS);
  const d = body.dados;

  if (body.acao === 'adicionar') {
    const autor = texto(d.autor, 80, 'Autor') || (sessao ? sessao.nome : '');
    const msg = texto(d.texto, 1000, 'Texto do aviso', true);
    gravarBloco(sheet, sheet.getLastRow() + 1, 1, [[autor, msg, dataDeHoje()]]);
    return { ok: true };
  }
  if (body.acao === 'remover') {
    sheet.deleteRow(numeroDeLinha(sheet, d.linha));
    return { ok: true };
  }
}

// ---------------------------------------------------------------
// GRAVAÇÃO: RELATOS
//   adicionar = PÚBLICO (estudantes), com validação e limite de envios
//   remover   = exige sessão
// ---------------------------------------------------------------
function gravarRelato(body) {
  const sheet = planilha(ABA_RELATOS);
  const d = body.dados;

  if (body.acao === 'adicionar') {
    const cache = CacheService.getScriptCache();
    const enviados = parseInt(cache.get('relatos_janela') || '0', 10);
    if (enviados >= MAX_RELATOS_JANELA) {
      throw new Error('Muitos relatos em pouco tempo. Tente novamente em alguns minutos.');
    }
    const descricao = texto(d.descricao, 500, 'Descrição', true);
    const linhaExp = numeroDeLinha(planilha(ABA_EXPERIMENTOS), d.experimento_linha);
    gravarBloco(sheet, sheet.getLastRow() + 1, 1, [[linhaExp, descricao, dataDeHoje()]]);
    cache.put('relatos_janela', String(enviados + 1), JANELA_RELATOS_S);
    return { ok: true };
  }

  // remover: só professor
  exigirSessao(body.token);
  if (body.acao === 'remover') {
    sheet.deleteRow(numeroDeLinha(sheet, d.linha));
    return { ok: true };
  }
}

// ---------------------------------------------------------------
// PROFESSORES: cadastro (chave mestra), login (gera token), logout
// ---------------------------------------------------------------
function gravarProfessor(body) {
  const sheet = planilha(ABA_PROFESSORES);
  const d = body.dados;

  if (body.acao === 'cadastrar') {
    exigirChaveMestra(d.chave);
    const nome = texto(d.nome, 80, 'Nome', true);
    const senha = String(d.senha || '');
    if (senha.length < 6 || senha.length > 100) throw new Error('A senha deve ter entre 6 e 100 caracteres.');

    // O ID é gerado pelo servidor (não aceita ID escolhido pelo navegador)
    const dados = sheet.getDataRange().getValues();
    const existentes = dados.slice(1).map(function (l) { return String(l[0]).toUpperCase(); });
    let id;
    do {
      id = 'LF' + (1000000 + Math.floor(Math.random() * 9000000));
    } while (existentes.indexOf(id) !== -1);

    gravarBloco(sheet, sheet.getLastRow() + 1, 1, [[id, nome, hashDeSenha(senha)]]);
    return { ok: true, id: id };
  }

  if (body.acao === 'login') {
    const id = texto(d.id, 40, 'ID', true).toUpperCase();
    const senha = String(d.senha || '');
    if (senha.length > 100) return { autorizado: false };

    verificarBloqueio('login_' + id, MAX_FALHAS);
    verificarBloqueio('login_global', MAX_FALHAS_LOGIN_GLOBAL);

    const dados = sheet.getDataRange().getValues();
    for (let i = 1; i < dados.length; i++) {
      if (String(dados[i][0]).toUpperCase() === id && conferirSenha(String(dados[i][2]), senha)) {
        // migra hash antigo (sem sal) para o formato novo, sem o usuário perceber
        if (!String(dados[i][2]).startsWith('v2$')) {
          gravarBloco(sheet, i + 1, 3, [[hashDeSenha(senha)]]);
        }
        limparFalhas('login_' + id);
        return { autorizado: true, nome: dados[i][1], token: criarSessao(id, String(dados[i][1])) };
      }
    }
    registrarFalha('login_' + id);
    registrarFalha('login_global');
    return { autorizado: false };
  }

  if (body.acao === 'logout') {
    encerrarSessao(body.token);
    return { ok: true };
  }
}

// ---------------------------------------------------------------
// CATEGORIAS (exige sessão)
// ---------------------------------------------------------------
function gravarCategoria(body) {
  const sheet = planilha(ABA_CATEGORIAS);
  const d = body.dados;

  if (body.acao === 'adicionar') {
    const nome = texto(d.nome, 40, 'Nome da categoria', true);
    const cor = /^#[0-9a-fA-F]{6}$/.test(String(d.cor || '')) ? d.cor : '#7f8c8d';
    const dados = sheet.getDataRange().getValues();
    for (let i = 1; i < dados.length; i++) {
      if (String(dados[i][0]).toUpperCase() === nome.toUpperCase()) {
        return { ok: true, jaExistia: true }; // categoria já existe, não duplica
      }
    }
    gravarBloco(sheet, sheet.getLastRow() + 1, 1, [[nome, cor]]);
    return { ok: true };
  }
}

// ---------------------------------------------------------------
// CONFIGURAÇÕES / MODO INVENTÁRIO (exige sessão; iniciar exige também a chave mestra)
// ---------------------------------------------------------------
function gravarConfig(body) {
  const sheet = planilha(ABA_CONFIG);
  const d = body.dados;

  function definir(chave, valor) {
    const dados = sheet.getDataRange().getValues();
    for (let i = 1; i < dados.length; i++) {
      if (String(dados[i][0]).trim() === chave) {
        gravarBloco(sheet, i + 1, 2, [[valor]]);
        return;
      }
    }
    gravarBloco(sheet, sheet.getLastRow() + 1, 1, [[chave, valor]]); // cria a linha se não existir
  }

  if (body.acao === 'ativarInventario') {
    exigirChaveMestra(d.chave);
    definir('modo_inventario', 'ativo');
    return { ok: true };
  }
  if (body.acao === 'encerrarInventario') {
    definir('modo_inventario', 'inativo');
    definir('ultimo_inventario_data', dataDeHoje());
    return { ok: true };
  }
  if (body.acao === 'cancelarInventario') {
    definir('modo_inventario', 'inativo');
    return { ok: true };
  }
}

// ---------------------------------------------------------------
// SENHAS
// Formato novo:  v2$<sal>$<sha256(sal:senha)>   (sal único por professor)
// Formato antigo (sha256 puro, 64 hex) ainda é aceito e migrado no 1º login.
// ---------------------------------------------------------------
function hashDeSenha(senha) {
  const sal = Utilities.getUuid().replace(/-/g, '');
  return 'v2$' + sal + '$' + gerarHash(sal + ':' + senha);
}

function conferirSenha(guardado, senha) {
  if (guardado.indexOf('v2$') === 0) {
    const partes = guardado.split('$');
    if (partes.length !== 3) return false;
    return textosIguais(partes[2], gerarHash(partes[1] + ':' + senha));
  }
  return textosIguais(guardado, gerarHash(senha)); // legado
}

function gerarHash(texto) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto);
  return bytes.map(b => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0')).join('');
}

function resposta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
