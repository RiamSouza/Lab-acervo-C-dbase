# Segurança: o que foi implementado e como testar

Este documento resume os mecanismos de segurança do sistema, como testá-los e as limitações conhecidas. Para instalar o sistema, veja o [manual de implantação](../MANUAL-IMPLANTACAO.md).

## O que mudou
1. **Login no servidor.** O servidor confere ID e senha e devolve um token (vale 6 h). Todas as gravações exigem o token.
   Única escrita sem login: enviar relato de problema (com limite de 20 envios / 10 min e validação).
2. **Chave mestra fora do código** (Propriedades do script). Uma chave padrão embutida no código deixa de funcionar.
3. **Relatos e links de manual** só são entregues a quem tem token.
4. **Bloqueio de tentativas:** 5 erros de senha (por ID) ou de chave mestra → 15 min de bloqueio.
5. **Escape de HTML** em todo texto exibido (impede XSS) e só links http/https.
6. **Validação** de tamanhos, status, números de linha, cores e links; gravação como texto (impede `=fórmula`).
7. **Trava de concorrência** (LockService) em toda gravação.
8. **Senhas com sal** (formato `v2$...`); senhas antigas migram sozinhas no primeiro login de cada professor.
9. **IDs de professor gerados pelo servidor;** senha nova com no mínimo 6 caracteres.
10. **Datas** exibidas como dd/mm/aaaa (corrige o texto "Thu Oct 22 2026 00:00:00 GMT-0300...").
11. Datas de aviso/relato/inventário agora vêm do servidor.

## Como testar que está seguro
### A) Automático (2 min)
Abra o arquivo `testes/teste-seguranca.html` no navegador, cole o endereço /exec do seu aplicativo e clique em "Executar testes".
Esperado: todas as linhas "✅ Protegido". Linhas "❌ VULNERÁVEL" = a versão nova não está na implantação ativa.
(O teste só usa linhas inexistentes e tokens falsos; não altera dados.)

### B) Manual (10 min), no site publicado
1. **Chave antiga:** Professor → Cadastrar com a chave padrão antiga (se a sua versão anterior tinha uma). Deve dar "Chave mestra incorreta".
2. **Cadastro correto:** com a chave nova deve cadastrar e mostrar o ID. Logo depois, entre com esse ID.
3. **Força bruta:** erre a senha de um ID 5 vezes; na 6ª, mesmo com a senha certa, deve aparecer "Muitas tentativas…". (Espere 15 min.)
4. **Sem login:** como estudante, clique F12 → Console e rode:
   `fetch(URL_SCRIPT,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({tipo:'Avisos',acao:'adicionar',dados:{autor:'x',texto:'invasor'}})}).then(r=>r.text()).then(console.log)`
   Deve responder "Sessão inválida ou expirada" e nada aparecer no mural.
5. **XSS:** como estudante, envie um relato com o texto `<img src=x onerror=alert(1)>`. Entre como professor:
   o texto deve aparecer literal na lista de relatos, **sem** janela de alerta. Depois descarte o relato.
6. **Fórmula:** publique um aviso `=1+1`. Na planilha a célula deve mostrar `=1+1` como texto.
7. **Link perigoso:** edite um experimento com imagem `javascript:alert(1)`; deve recusar.
8. **Sessão:** entre como professor, espere ou use "Voltar" e tente reutilizar a tela; ações pedem novo login.
9. **Datas:** o mural e "Último inventário" devem mostrar dd/mm/aaaa.
10. **Fluxo normal:** cadastrar/editar/remover experimento, aviso, relato → confirmar defeito, inventário.

## O que continua como limitação (declare no relatório)
- O endereço /exec continua público (por ser o que o site usa); a proteção agora é o token.
- Qualquer professor autenticado pode editar/apagar tudo (não há perfis).
- Quem souber a chave mestra pode cadastrar professor (é o desenho do sistema).
- Bloqueio por tentativas pode travar um ID por 15 min se alguém errar de propósito (troca por disponibilidade).
- SHA-256 com sal não é um algoritmo lento (bcrypt/Argon2 não existem no Apps Script); a planilha precisa continuar privada.
- Sessões ficam no cache do Google: se ele for esvaziado, o professor só precisa entrar de novo.
- Identificação por número de linha e relatos sempre ligados à primeira unidade do grupo (não alterados).
- Cotas e disponibilidade do Google continuam sendo dependência externa.
- Os testes automáticos rodaram num simulador do Apps Script e num navegador simulado (jsdom), não no Google real:
  por isso o teste B é indispensável.
