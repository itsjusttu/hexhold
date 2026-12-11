# Running the keeper on a VPS

About 20 minutes. You need: a card for the VPS, the SSH key you made, and the Codespace (to send GNOT to the new key).

## 1. Create the server

[Vultr](https://www.vultr.com) takes Visa, Mastercard and PayPal. A Vietnamese card must have online international payments turned on in your bank app; if the card is refused, add PayPal instead.

1. Sign up, add a payment method.
2. **Deploy** → **Cloud Compute – Shared CPU** → **Regular Performance**.
3. Location: **Singapore**. Image: **Ubuntu 24.04 LTS x64**. Plan: **1 vCPU, 1 GB RAM, 25 GB** (about $5/month).
4. Turn **Automatic Backups off** (it costs extra; the server holds nothing that cannot be rebuilt).
5. **SSH Keys**: add your public key. Hostname: `hexhold-keeper`. Deploy.
6. Copy the server's IP address.

## 2. Log in and prepare the system

```sh
ssh root@SERVER_IP
```

Then, on the server:

```sh
apt update && apt -y upgrade
ufw allow OpenSSH && ufw --force enable

# 2 GB of swap, so that building gnokey fits in 1 GB of RAM
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# Node 22
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt -y install nodejs git
node --version   # v22.x
```

## 3. Build gnokey v1.8.1

```sh
curl -fsSL https://go.dev/dl/go1.25.9.linux-amd64.tar.gz | tar -C /usr/local -xz
git clone --depth 1 --branch v1.8.1 https://github.com/gnolang/gno.git /opt/gno
cd /opt/gno && git rev-parse HEAD   # must print 296f29ac3a70e2110bdc84c0975aa43625b31132
/usr/local/go/bin/go build -o /usr/local/bin/gnokey ./gno.land/cmd/gnokey
gnokey --help | head -3
```

## 4. A user and a key for the keeper

```sh
useradd --system --create-home --shell /usr/sbin/nologin keeper
sudo -u keeper gnokey add hexhold-keeper -home /home/keeper/.gno
```

gnokey asks for a password twice, then prints the key's address and a 24-word mnemonic. **Write the mnemonic on paper.** It is the key; it never goes into a file, a chat or the repository.

```sh
sudo -u keeper gnokey list -home /home/keeper/.gno   # shows the address, g1...
```

In the Codespace, send the new key 50 GNOT:

```sh
gnokey maketx send -send 50000000ugnot -to KEEPER_ADDRESS \
  -gas-wanted 2000000 -gas-fee 3000ugnot -broadcast \
  -chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 hexhold-deployer
```

## 5. Install the keeper

The keeper is one file, `keeper/keeper.ts`. From the computer that has the repository:

```sh
ssh root@SERVER_IP mkdir -p /opt/hexhold-keeper
scp keeper/keeper.ts keeper/deploy/hexhold-keeper.service root@SERVER_IP:/opt/hexhold-keeper/
```

(Or on the server, `nano /opt/hexhold-keeper/keeper.ts` and paste the file.)

On the server, write the settings. Put your key's password after `KEEPER_PASSWORD=`. The keeper watches its own balance and warns below `KEEPER_MIN_GNOT`; `KEEPER_WATCH` lists other addresses to watch:

```sh
cat > /etc/hexhold-keeper.env <<'EOF'
KEEPER_KEY=hexhold-keeper
KEEPER_PASSWORD=
GNOKEY=/usr/local/bin/gnokey
GNOKEY_HOME=/home/keeper/.gno
HEXHOLD_RPC=https://rpc.onyx.testnets.gno.land:443
HEXHOLD_CHAIN_ID=onyx-1
HEXHOLD_WORLD=gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v5
KEEPER_INTERVAL=30
KEEPER_GAS=1000000000
KEEPER_GRACE_EPOCHS=0
KEEPER_MIN_GNOT=20
KEEPER_WATCH=g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj=100
EOF
chmod 600 /etc/hexhold-keeper.env
nano /etc/hexhold-keeper.env   # fill in the password
```

Start it as a service:

```sh
cp /opt/hexhold-keeper/hexhold-keeper.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now hexhold-keeper
systemctl status hexhold-keeper
```

## 6. Day to day

| What | Command |
|---|---|
| Watch the log | `journalctl -u hexhold-keeper -f` |
| Last hour of the log | `journalctl -u hexhold-keeper --since "1 hour ago"` |
| Warnings (low balance, RPC down or stale) | `journalctl -u hexhold-keeper \| grep WARNING` |
| Restart | `systemctl restart hexhold-keeper` |
| Update the keeper | copy the new `keeper.ts` to `/opt/hexhold-keeper/`, then restart |
| Stop | `systemctl stop hexhold-keeper` |

When the RPC is slow, the log shows `trying again` lines and, if a whole round fails, `WARNING: RPC looks DOWN` or `WARNING: RPC looks STALE` (a lagging node served an older world than one already seen). The keeper then waits longer between rounds, up to 5 minutes, and logs `RPC OK again` when it recovers. `HEXHOLD_RPC` can list several URLs, comma-separated, as fallbacks.

systemd restarts the keeper 10 seconds after any crash, and starts it again when the server reboots.
