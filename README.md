# Controle de canhotos retidos

Site em HTML, CSS e JavaScript puros, com banco de dados no Supabase e hospedagem na Vercel.

| Arquivo                       | O que é                                          |
| ----------------------------- | ------------------------------------------------ |
| `index.html`, `css/style.css` | Telas e visual                                   |
| `js/config.js`                | Endereço e chave pública do Supabase (preencher) |
| `js/banco.js`                 | Tudo que lê e grava no Supabase                  |
| `js/app.js`                   | Funcionamento das telas                          |
| `supabase/schema.sql`         | Tabelas, permissões e regras do banco            |
| `lib/`, `css/fonte.css`       | Bibliotecas prontas (Supabase, print) e a fonte  |
| `vercel.json`                 | Cabeçalhos de segurança                          |

## 1. Criar o banco no Supabase

1. Crie um projeto em <https://supabase.com/dashboard>. A região São Paulo fica mais perto.
2. Abra **SQL Editor**, cole todo o conteúdo de `supabase/schema.sql` e clique em **Run**. O painel pode avisar que
   há comandos destrutivos: são os que recriam as permissões, e nenhum apaga dados.
3. Na mesma tela, rode o `dados.sql` (entregue separado), que traz os canhotos já cadastrados. No fim ele mostra
   57 pendentes (R$ 39.668) e 11 pagos (R$ 11.875).
4. Em **Table Editor**, abra a tabela `fornecedores` e importe o `fornecedores.csv` (também separado).

## 2. Criar os acessos

1. Em **Authentication**, nas configurações de cadastro, desligue **Allow new users to sign up**. Assim ninguém cria
   conta por fora.
2. Em **Authentication > Users**, crie cada pessoa com e-mail e senha, já confirmada.
3. No **SQL Editor**, libere cada uma. Comece por você, como `admin`:

```sql
select privado.liberar_usuario('voce@empresa.com.br', 'admin');
select privado.liberar_usuario('colega@empresa.com.br', 'editor');
```

- `editor` vê, cadastra, edita, exclui e dá baixa.
- `admin` faz tudo isso e também usa o botão **Alterar valores**.

Para tirar o acesso ou trocar uma senha esquecida, apague a pessoa em **Authentication > Users**. Para trocar a senha,
crie e libere de novo. Os canhotos continuam no banco, mas perdem o registro de quem os cadastrou.

## 3. Ligar o site ao banco

No painel do Supabase, clique em **Connect** e copie o endereço do projeto e a chave **publishable** para o arquivo
`js/config.js`:

```js
window.CONFIG = {
  supabaseUrl: "https://SEU-PROJETO.supabase.co",
  supabaseKey: "sb_publishable_...",
};
```

Nunca use a chave `sb_secret_...` nem a `service_role`: elas ignoram todas as regras do banco.

## 4. Publicar

1. Crie um repositório **privado** no GitHub e envie os arquivos desta pasta, com o `index.html` na raiz.
2. Não envie `dados.sql` nem `fornecedores.csv`: são dados da empresa.
3. Na Vercel, importe o repositório com o preset **Other** e deixe os comandos de build vazios.

## Bom saber

- Excluir um canhoto no site só o esconde. A linha continua na tabela `canhotos`, com a data em `excluido_em`.
- No plano gratuito, o Supabase pausa projetos com pouco uso por 7 dias. Para voltar, abra o projeto no painel e
  clique em **Resume project**.
