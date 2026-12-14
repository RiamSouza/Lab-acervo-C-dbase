# Sistema de gerenciamento de acervo de laboratório

Ferramenta web de baixo custo para catalogar, consultar e gerenciar o acervo de um laboratório de ensino: busca de materiais por estudantes, painel para professores e monitores, mural de avisos, relatos de defeitos e modo inventário.

Desenvolvida no Laboratório de Física do Instituto Federal de Educação, Ciência e Tecnologia de São Paulo (IFSP), Campus Caraguatatuba, no âmbito de um projeto de monitoria. Os dados ficam em uma planilha do Google Sheets, a lógica no Google Apps Script e a interface no GitHub Pages.

## Estrutura do repositório

```
index.html, style.css, script.js   interface (GitHub Pages)
Codigo.gs                          servidor (Google Apps Script)
preencher_links.gs                 preenchimento em lote de links do Drive (opcional)
testes/                            testes de segurança e de desempenho
MANUAL-IMPLANTACAO.md              como instalar em outra instituição
MANUAL-USO.md                      como usar o painel (professores e monitores)
docs/SEGURANCA.md                  mecanismos de segurança e como testá-los
```

## Como usar

- **Instituição que quer instalar o sistema:** leia o [Manual de implantação](MANUAL-IMPLANTACAO.md).
- **Professor ou monitor:** leia o [Manual de uso](MANUAL-USO.md).

## Aviso

O sistema foi testado em cenários conhecidos de segurança e com até 5 usuários simultâneos. Os testes não substituem uma auditoria de segurança. Não publique a URL do seu aplicativo nem a chave mestra neste repositório.

## Citação

SOUZA, R. W. **Lab-F-sica**: sistema web para gerenciamento do acervo do Laboratório de Física. Caraguatatuba: Instituto Federal de Educação, Ciência e Tecnologia de São Paulo, 2026.

## Licença

Defina a licença antes de publicar (por exemplo, MIT ou CC BY 4.0 para a documentação).
