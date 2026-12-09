# The backup keeper in GitHub Actions

About 10 minutes. The workflow [keeper-backup.yml](../../.github/workflows/keeper-backup.yml)
cranks only when a turn is a whole epoch late, which means the VPS keeper is
down. It signs with its own key, which holds little GNOT. That key's mnemonic
is stored as an encrypted GitHub secret; it never goes into a file or the
repository.

## 1. Make the backup key (in the Codespace)

```sh
gnokey add hexhold-backup
```

gnokey asks for a password twice, then prints the address and a 24-word
mnemonic. Keep the terminal open for step 2, and write the mnemonic on paper.

Send the key 10 GNOT. That is enough for about 30 turns if the VPS is down
for a long time:

```sh
gnokey maketx send -send 10000000ugnot -to BACKUP_ADDRESS \
  -gas-wanted 2000000 -gas-fee 3000ugnot -broadcast \
  -chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 hexhold-deployer
```

## 2. Store the mnemonic as a secret

On GitHub: the repository → **Settings** → **Secrets and variables** →
**Actions** → **New repository secret**.

- Name: `BACKUP_KEEPER_MNEMONIC`
- Secret: the 24 words, separated by single spaces, on one line.

Then clear the terminal (`clear`) so the words are no longer on screen.

## 3. Watch the balances

Same page, **Variables** tab → **New repository variable**:

- Name: `KEEPER_WATCH`
- Value: `g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj=100,g1etpkxk850wvgkfzpvxlh5d50urvtaakmq68pak=20,BACKUP_ADDRESS=3`

The [balances](../../.github/workflows/balances.yml) workflow then fails, and
GitHub emails you, when one of them runs low. Add the agent's address with
`=5` if it runs on the VPS.

## 4. Check it

**Actions** → **keeper backup** → **Run workflow**. While the VPS keeper is up,
the "Crank if the main keeper is late" step shows the backup key's balance,
then `nothing due`. A warning "No backup keeper" means the secret's name is wrong.

Do the same for **balances**: the run lists each watched address and its
balance.

## When the repository is public

Change the schedule in `keeper-backup.yml` from `"7 * * * *"` to
`"7,37 * * * *"`, so the backup checks every 30 minutes. Public repositories
have unlimited Actions minutes.
