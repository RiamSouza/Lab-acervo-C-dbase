# Manual de instalação

Este manual explica como colocar o sistema de gerenciamento de acervo de laboratório em funcionamento em outra instituição, usando apenas uma conta Google e uma conta no GitHub. Não há servidor a contratar.

> **Observação:** para a instalação, é necessário configurar a URL do aplicativo web, a chave mestra de acesso e, opcionalmente, o nome da instituição exibido na interface. O código-base deve ser adaptado às necessidades da instituição interessada em utilizá-lo, independentemente da área de atuação (Física, Matemática, Recursos Naturais/Química, entre outras).

> **Importante:** nunca publique no repositório a URL real do seu aplicativo nem a chave mestra. Cada instituição usa a sua própria URL e a sua própria chave.

## 1. Visão geral

O sistema tem três partes:

| Parte | Arquivos | Onde fica |
|---|---|---|
| Interface (front-end) | `index.html`, `style.css`, `script.js` | GitHub Pages |
| Servidor (back-end) | `Codigo.gs` | Google Apps Script, ligado à planilha |
| Banco de dados | planilha do Google Sheets | Google Drive |

Opcionais: `preencher_links.gs` (preenche em lote os links de imagens, manuais e roteiros no Drive) e a pasta `testes/` (páginas de teste de segurança e desempenho).

## 2. Requisitos

- Uma conta Google (preferencialmente institucional, para que o sistema não dependa de uma conta pessoal).
- Uma conta no GitHub.
- Um navegador atualizado.

## 3. Passo a passo

### 3.1 Criar a planilha

Crie uma planilha no Google Sheets com as abas abaixo. Os nomes precisam ser exatamente estes (ou então altere as constantes no início do `Codigo.gs`). A primeira linha de cada aba é o cabeçalho.

| Aba | Colunas |
|---|---|
| `Base de Dados` | A experimento · B categoria · C localização · D componentes · E status · F URL da imagem · G URL do manual · H URL do roteiro · I número de patrimônio |
| `Avisos` | A autor · B texto · C data |
| `Relatos` | A linha do experimento · B descrição · C data |
| `Professores` | A identificador · B nome · C senha (hash) |
| `Categorias` | A nome · B cor |
| `Configuracoes` | A chave · B valor (linha 2: `modo_inventario` e `inativo`) |

Observações:

- Cada linha de `Base de Dados` corresponde a **uma unidade física**. O status aceito é `Ativo`, `Em Reparo`, `Com Defeito` ou `Desativado`.
- Na aba `Configuracoes` (sem acento), preencha a linha 2 com `modo_inventario` na coluna A e `inativo` na coluna B. O sistema acrescenta os demais parâmetros sozinho.
- Não preencha a aba `Professores` manualmente. O sistema gera o identificador e o hash da senha no cadastro (passo 3.6).

### 3.2 Colocar o servidor no Apps Script

1. Na planilha, abra **Extensões → Apps Script**.
2. Apague o conteúdo do arquivo `Código.gs` e cole o conteúdo de `Codigo.gs` do repositório do projeto (https://github.com/RiamSouza/Lab-acervo-C-dbase).
3. Se os nomes das abas forem diferentes dos da tabela acima, ajuste as constantes `ABA_...` no início do arquivo.

### 3.3 Definir a chave mestra

A chave mestra autoriza o cadastro de novos professores e o início do inventário. Ela **não** fica no código.

1. No Apps Script, abra **Configurações do projeto** (ícone de engrenagem).
2. Em **Propriedades do script**, adicione a propriedade `CHAVE_MESTRE_LAB`.
3. Como valor, escolha uma chave que só os responsáveis conheçam.

Sem essa propriedade, o cadastro de professores e o inventário ficam bloqueados, de propósito.

### 3.4 Publicar o aplicativo web

1. No Apps Script, clique em **Implantar → Nova implantação**.
2. Tipo: **Aplicativo da Web**.
3. Executar como: **Eu**. Quem pode acessar: **Qualquer pessoa**.
4. Autorize o acesso quando solicitado. Se aparecer o aviso de app não verificado, clique em **Avançado** e depois em **Acessar** (nome do projeto). Em seguida, copie a URL terminada em `/exec`.

Sempre que alterar o código, use **Implantar → Gerenciar implantações → editar → Nova versão**. Assim a URL não muda.

### 3.5 Configurar e publicar a interface

1. Em `script.js`, substitua o valor de `URL_SCRIPT` pela URL copiada no passo anterior.
2. Ajuste o título e o nome da instituição em `index.html`, se desejar.
3. Crie um repositório no GitHub e envie `index.html`, `style.css` e `script.js`.
4. No repositório, abra **Settings → Pages**, escolha a branch principal e salve. O endereço do site aparecerá na própria página.

### 3.6 Cadastrar o primeiro professor

1. Abra o site e escolha **Sou professor / monitor**.
2. Na aba **Cadastrar**, informe nome, senha (mínimo de 6 caracteres) e a chave mestra definida no passo 3.3.
3. O sistema mostra o identificador do professor. Guarde-o: ele é necessário para entrar.

### 3.7 Cadastrar o acervo

Cadastre as categorias na aba `Categorias` e os itens pelo painel (**Adicionar experimento**) ou diretamente na planilha, respeitando as colunas do passo 3.1.

Links de imagem, manual e roteiro:

- Manual e roteiro (PDF): compartilhe o arquivo do Drive como "Qualquer pessoa com o link" e cole o link.
- Imagem: use o formato `https://drive.google.com/uc?export=view&id=ID_DO_ARQUIVO`.
- Para preencher muitos links de uma vez, use `preencher_links.gs` (instruções no cabeçalho do arquivo).

## 4. Testes

Antes de usar no dia a dia, confira:

- login com o identificador e a senha cadastrados;
- um identificador inventado é recusado;
- cadastro de um item e mudança de status;
- publicação de um aviso no mural;
- envio de um relato como estudante e conferência pelo painel;
- modo inventário bloqueando a consulta de estudantes.

A pasta `testes/` traz páginas que automatizam os testes de segurança e de desempenho. Em cada uma, cole a URL do seu aplicativo no campo indicado e siga as instruções da página. Execute-as somente no seu próprio ambiente.

## 5. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Mensagem de aba não encontrada | O nome da aba não bate com a constante no `Codigo.gs` (acentos e maiúsculas contam). |
| Cadastro de professor recusado | A propriedade `CHAVE_MESTRE_LAB` não foi criada ou a chave digitada está errada. |
| Alteração no código não aparece | Faltou criar uma **Nova versão** na implantação. |
| Imagem não aparece | O link não está no formato `uc?export=view&id=...` ou o arquivo não está compartilhado. |
| Identificador bloqueado | Houve 5 tentativas erradas seguidas. Aguarde 15 minutos. |
| Categoria aparece sem cor | A categoria não está na aba `Categorias` ou o nome tem espaço extra. |

## 6. Segurança e limitações

- A verificação de acesso é feita no servidor, com token de sessão de 6 horas.
- Após 5 senhas erradas, o identificador é bloqueado por 15 minutos.
- Todos os professores têm o mesmo nível de acesso.
- O sistema depende da conta Google que hospeda a planilha. Faça cópias de segurança da planilha e do código periodicamente.
- Os testes de segurança cobrem cenários conhecidos e não substituem uma auditoria.

## 7. Transferir para outra conta

Para passar a planilha, o Apps Script e o repositório a outra pessoa ou conta, siga a ordem: planilha, Apps Script (nova implantação e nova URL), teste e, por último, o repositório do GitHub. Lembre-se de atualizar o `URL_SCRIPT` no `script.js`.
