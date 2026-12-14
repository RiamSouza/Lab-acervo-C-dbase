/**
 * FERRAMENTA DE PREENCHIMENTO AUTOMÁTICO DE LINKS
 * Cole esta função no MESMO projeto do Codigo.gs (arquivo .gs separado,
 * ou no final do Codigo.gs mesmo - tanto faz).
 *
 * COMO USAR:
 * 1. Crie 3 pastas no Google Drive: "Imagens", "Manuais", "Roteiros".
 * 2. Nomeie cada arquivo IGUAL ao nome do experimento na planilha
 *    (ex: o arquivo do Paquímetro deve se chamar "Paquimetro.jpg" -
 *    acento e maiúscula não importam, o script ignora isso).
 * 3. Pegue o ID de cada pasta: abra a pasta no Drive, o ID é o trecho
 *    da URL depois de "folders/".
 * 4. Cole os 3 IDs nas constantes abaixo.
 * 5. No editor do Apps Script, selecione esta função no menu suspenso
 *    (ao lado do botão "Depuração") e clique em "Executar".
 * 6. Na primeira vez, ele pede autorização pra acessar seu Drive - aceite.
 * 7. Roda quantas vezes quiser - atualiza tudo de novo sem duplicar nada.
 *
 * O que a função faz:
 * - Libera o compartilhamento ("qualquer pessoa com o link") de cada arquivo.
 * - Gera o link certo pra cada tipo (imagem no formato especial, manual/roteiro normal).
 * - Preenche as colunas F, G e H de TODAS as linhas cujo nome bate com o
 *   arquivo - então se você tem 45 linhas de "Paquímetro", um arquivo só
 *   chamado "Paquimetro.jpg" já preenche as 45 linhas de uma vez.
 */

const PASTA_IMAGENS_ID = "COLE_AQUI_O_ID_DA_PASTA_IMAGENS";
const PASTA_MANUAIS_ID = "COLE_AQUI_O_ID_DA_PASTA_MANUAIS";
const PASTA_ROTEIROS_ID = "COLE_AQUI_O_ID_DA_PASTA_ROTEIROS";

function preencherLinksAutomaticamente() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(ABA_EXPERIMENTOS);
  if (!sheet) throw new Error('Aba de experimentos não encontrada: ' + ABA_EXPERIMENTOS);

  function normalizar(txt) {
    return txt.toString().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  function mapearPasta(folderId) {
    const mapa = {};
    if (!folderId || folderId.startsWith('COLE_AQUI')) return mapa;

    const pasta = DriveApp.getFolderById(folderId);
    const arquivos = pasta.getFiles();
    while (arquivos.hasNext()) {
      const arquivo = arquivos.next();
      arquivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const nomeSemExtensao = arquivo.getName().replace(/\.[^/.]+$/, '');
      mapa[normalizar(nomeSemExtensao)] = arquivo.getId();
    }
    return mapa;
  }

  const mapaImagens = mapearPasta(PASTA_IMAGENS_ID);
  const mapaManuais = mapearPasta(PASTA_MANUAIS_ID);
  const mapaRoteiros = mapearPasta(PASTA_ROTEIROS_ID);

  const dados = sheet.getDataRange().getValues();
  let contImg = 0, contManual = 0, contRoteiro = 0;

  for (let i = 1; i < dados.length; i++) {
    const nomeExp = normalizar(dados[i][0]);
    if (!nomeExp) continue;

    if (mapaImagens[nomeExp]) {
      sheet.getRange(i + 1, 6).setValue('https://drive.google.com/thumbnail?id=' + mapaImagens[nomeExp] + '&sz=w1000');
      contImg++;
    }
    if (mapaManuais[nomeExp]) {
      sheet.getRange(i + 1, 7).setValue('https://drive.google.com/file/d/' + mapaManuais[nomeExp] + '/view');
      contManual++;
    }
    if (mapaRoteiros[nomeExp]) {
      sheet.getRange(i + 1, 8).setValue('https://drive.google.com/file/d/' + mapaRoteiros[nomeExp] + '/view');
      contRoteiro++;
    }
  }

  const resumo = `Concluído!\nImagens vinculadas: ${contImg}\nManuais vinculados: ${contManual}\nRoteiros vinculados: ${contRoteiro}`;
  Logger.log(resumo);
  SpreadsheetApp.getUi().alert(resumo);
}
