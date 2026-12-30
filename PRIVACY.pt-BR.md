# Política de privacidade do Hexed

Rascunho. Não revisado por advogado.

Última alteração: veja o histórico deste arquivo e o CHANGELOG.md.

## 1. Quem é o responsável

O Hexed é um programa gratuito para Windows. O responsável é 1kookieh, no GitHub: https://github.com/1kookieh
Contato: um relato privado em https://github.com/1kookieh/hexed/security/advisories/new. Só você e o responsável podem ler. Sem conta no GitHub, use "Relatar um erro" no app.

O Hexed não tem contas, anúncios nem telemetria. O autor só recebe as mensagens que você escreve e envia (seção 2, "Mensagens ao autor").

## 2. O que sai do seu computador, e para quem

O Hexed envia dados só para os serviços abaixo. Cada serviço também vê o seu endereço IP, como qualquer site.

| Serviço                                     | O que é enviado                                                                                                                                             | Para quê                                                                    |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| deadlock-api.com                            | O número da sua conta Steam. A partida em que você está, com os jogadores. O que você pesquisa. Sua chave da API, só se você digitou uma nas Configurações. | Estatísticas, builds, seu perfil, o Lobby e os times de uma partida.        |
| deadlock-api.com (imagens)                  | O endereço de cada imagem de herói, item ou rank.                                                                                                           | Mostrar essas imagens.                                                      |
| GitHub                                      | Uma consulta sobre a versão mais nova do Hexed. As builds diárias são lidas do GitHub Pages.                                                                | Verificar atualizações e obter as builds do dia. Nada sobre você é enviado. |
| Steam (avatares e notícias da Steam)        | O endereço de cada imagem que o Hexed mostra, e o idioma do app ao ler notas de atualização do Deadlock.                                                      | Mostrar as imagens dos jogadores e as notas de atualização da Valve no seu idioma. Nada sobre você é enviado. |
| Discord, se estiver aberto neste computador | O que você faz no Deadlock enquanto ele roda: seu herói, o tipo de partida, quantos estão no seu grupo e desde quando.                                      | Mostrar isso no seu perfil do Discord, com o ícone do Hexed.                |

Observações:

- O texto da pesquisa e os números de conta vão só para a deadlock-api.com. Eles não são gravados no log.
- O app lê as builds diárias que o projeto publica no GitHub Pages. Quando esses arquivos faltam ou estão antigos, o app pergunta diretamente à deadlock-api.com.
- O Discord mostra essa atividade a outras pessoas, conforme a sua privacidade lá. Ela não tem nome, número de conta nem número de partida. Desligue em Configurações, Partidas. Versões até a 1.9.4 não têm isso.
- O Hexed não envia sozinho seus arquivos, suas configurações nem seu log para ninguém. O relatório de suporte só vai junto de uma mensagem se você ligar essa opção.
- Esses serviços podem tratar os dados fora do seu país. O autor não confirmou onde ficam os servidores.

### Mensagens ao autor

"Relatar um erro" e "Sugerir uma ideia", no app, abrem uma janela para escrever ao autor. Nada é enviado antes de você apertar "Enviar".

- **O que é enviado:** o tipo da mensagem, o seu texto, o contato que você pode escrever e o seu idioma. O app também envia a versão do Hexed e a do Windows. Se você ligar a opção, o relatório de suporte vai junto: dá para ler antes.
- **O caminho:** o app envia a mensagem direto para um canal privado do autor no Discord. O Discord vê o seu endereço IP, como qualquer serviço, e trata os dados conforme a política dele. A mensagem no canal não mostra o seu IP.
- **Por quanto tempo:** a mensagem fica nesse canal até o autor apagar. Para pedir que a sua seja apagada, escreva outra na mesma janela e diga quando enviou.

Versões até a 2.1.0 abrem um formulário no GitHub, e o site também. Lá o texto é público.

## 3. O que fica no seu computador

O Hexed guarda seus arquivos nesta pasta: `%APPDATA%\Hexed`.

| O quê                                                                  | Guardado por                                                                                                                 |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Configurações (`settings.json`), incluindo o número da sua conta Steam | Até você alterar ou apagar.                                                                                                  |
| Bases (`bases.json`)                                                   | Substituídas pela próxima execução diária.                                                                                   |
| Estatísticas das partidas e do Broker (`pool.json`, `broker.json`)     | Substituídas pela próxima execução diária.                                                                                   |
| Estatísticas da API (pasta `cache`)                                    | Arquivos com mais de 14 dias são apagados. O app verifica ao iniciar e depois a cada 24 horas.                               |
| Respostas sobre outros jogadores (pesquisa, perfis, Lobby)             | Só na memória, enquanto o app roda. Não são gravadas em disco.                                                               |
| Seu histórico de partidas (pasta `history`)                            | Até você apagar seus dados. O Hexed não apaga sozinho.                                                                       |
| Cópias de arquivos do jogo (pasta `backups`)                           | No máximo 5 cópias de cada tipo. Cópias com mais de 30 dias são apagadas. A cópia mais antiga de cada tipo fica até 90 dias. |
| Log (`logs\hexed.log`)                                                 | 30 dias, e no máximo 512 KB. Nomes, caminhos e números longos são mascarados antes de serem gravados.                        |

Mais detalhes:

- Sua chave da API, se você informou uma, é criptografada pelo Windows para a sua conta de usuário. Ela só é guardada se o Windows puder criptografá-la.
- As imagens de outros jogadores são removidas do navegador interno quando o app inicia e quando fecha.
- O relatório para suporte é mostrado na tela. Ele contém as últimas 200 linhas do log, mascaradas. Ele só sai daqui quando você o envia com uma mensagem.

## 4. Dados de outras pessoas

O Hexed mostra dados públicos de partidas de outros jogadores. Esses dados vêm da deadlock-api.com, que mostra as partidas de todas as contas.

Se você quer que suas partidas saiam desse site, peça lá: https://deadlock-api.com/data-privacy. Você entra com a Steam. O site diz que a mudança leva de 24 a 48 horas. Quando o site responde que uma conta é protegida, o Hexed não mostra nome, foto nem partidas dela a outras pessoas.

## 5. Seus controles

Nas Configurações, abra "Backups e dados":

- Abrir a pasta de dados.
- Ver o relatório de suporte e salvá-lo como arquivo, se quiser.
- Desfazer tudo o que o Hexed alterou no jogo.
- Apagar meus dados. Isso apaga o que o Hexed guarda neste computador, inclusive os backups dos arquivos do jogo, e fecha o app. Desfaça as alterações no jogo antes.

O desinstalador pergunta as mesmas duas coisas: desfazer as alterações no jogo e apagar os dados.

## 6. Seus direitos (LGPD)

Lei 13.709/2018 (LGPD), artigos 9 e 18: https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm

Você pode pedir:

- informações sobre os dados e como são usados (art. 9);
- confirmação, acesso, correção, eliminação, portabilidade e informação sobre compartilhamento (art. 18).

A maior parte você faz no próprio app: abrir a pasta, desfazer as alterações no jogo e apagar seus dados. Para o resto, use o contato da seção 1.

Para as partidas na deadlock-api.com, use esse site (seção 4).

## 7. Base legal

O autor só recebe os dados que você escreve em uma mensagem, e você decide enviá-la. Os serviços recebem dados apenas quando você usa um recurso que precisa deles. Esta seção não foi revisada por advogado.

## 8. Crianças

O Hexed não coleta dados de crianças de forma específica. Ele não tem contas.

## 9. Alterações desta política

As alterações ficam no histórico deste arquivo e no CHANGELOG.md. O histórico tem a data de cada uma.
