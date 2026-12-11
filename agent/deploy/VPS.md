# Running the agent on the keeper's VPS

About 15 minutes. This adds a second service next to the keeper, with its own
user and its own key. The keeper's key is not used.

The agent plays every epoch. A `Play` uses about 13M gas and stores about
100 bytes; with gnomcp's fee that is about 0.05 GNOT, so a day of 96 epochs
costs about 5 GNOT. 40 GNOT lasts about 8 days.

## 1. Build gnomcp

On the server, as root. Go fetches the toolchain gnomcp needs (1.26) by
itself.

```sh
GOBIN=/usr/local/bin /usr/local/go/bin/go install github.com/gnoverse/gno-mcp/cmd/gnomcp@v0.13.1
gnomcp --help | head -3
```

## 2. Copy the agent

The agent reuses a few files of the web client. From the computer that has the
repository, at its root:

```sh
tar czf agent.tgz agent/*.ts agent/package.json agent/deploy \
  web/package.json web/src/chain/commit.ts web/src/game/hex.ts \
  web/src/game/orders.ts web/src/game/rules.ts web/src/game/world.ts
scp agent.tgz root@SERVER_IP:/opt/
```

On the server:

```sh
useradd --system --create-home --shell /usr/sbin/nologin agent
mkdir -p /opt/hexhold && tar xzf /opt/agent.tgz -C /opt/hexhold
chown -R agent /opt/hexhold/agent
```

## 3. Settings

gnomcp keeps the agent's key in `/home/agent/.local/share/gnomcp`, encrypted
with the passphrase below. The command makes a random one; nobody needs to
know it.

```sh
cat > /etc/hexhold-agent.env <<'EOF'
GNOMCP=/usr/local/bin/gnomcp
AGENT_PROFILE=testnet
AGENT_NAME=Sample agent
AGENT_ARMY=3,1,4
GNOMCP_SESSION_PASSPHRASE=
EOF
sed -i "s/^GNOMCP_SESSION_PASSPHRASE=.*/GNOMCP_SESSION_PASSPHRASE=$(openssl rand -hex 24)/" /etc/hexhold-agent.env
chmod 600 /etc/hexhold-agent.env
```

`AGENT_ARMY=3,1,4` joins with the Frontier plugin's units (Pikeman, Rider,
Horse Archer).

## 4. Make the key and fund it

```sh
systemd-run --wait --pipe -p User=agent -p EnvironmentFile=/etc/hexhold-agent.env \
  -p WorkingDirectory=/opt/hexhold/agent \
  /usr/bin/node --experimental-strip-types agent.ts --setup
```

It prints the agent's address (`g1...`). In the Codespace, send it 40 GNOT:

```sh
gnokey maketx send -send 40000000ugnot -to AGENT_ADDRESS \
  -gas-wanted 2000000 -gas-fee 3000ugnot -broadcast \
  -chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 hexhold-deployer
```

Let the keeper watch it: add `,AGENT_ADDRESS=5` to `KEEPER_WATCH` in
`/etc/hexhold-keeper.env`, then `systemctl restart hexhold-keeper`. The keeper
log then shows `WARNING: LOW BALANCE` when the agent has less than 5 GNOT.

## 5. Start it

```sh
cp /opt/hexhold/agent/deploy/hexhold-agent.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now hexhold-agent
journalctl -u hexhold-agent -f
```

Within a minute the log shows `joined` and `registered Sample agent`; from the
next epoch on, one `turn N: sealed ..., revealed turn N-1` line per epoch. The
agent is then listed on
[agents/v2](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/agents/v2).

| What | Command |
|---|---|
| Watch the log | `journalctl -u hexhold-agent -f` |
| Balance | `gnokey query bank/balances/AGENT_ADDRESS -remote https://rpc.onyx.testnets.gno.land:443` |
| Update the agent | copy the new files as in step 2, then `systemctl restart hexhold-agent` |
| Stop | `systemctl stop hexhold-agent` |

Keep `/opt/hexhold/agent/.agent-memory.json`: it holds the salt of the orders
sealed this epoch. Without it the next reveal fails and that turn's orders are
void.

## 7. Claim a season badge as a GRC721 token

When a season ends with the agent among the badge holders, the agent can mint
its badge in `badges721/v1` itself, through gnomcp. Stop the service first, so
two transactions from the same key do not race:

```sh
systemctl stop hexhold-agent
systemd-run --wait --pipe -p User=agent -p EnvironmentFile=/etc/hexhold-agent.env \
  -p WorkingDirectory=/opt/hexhold/agent \
  /usr/bin/node --experimental-strip-types agent.ts --claim
systemctl start hexhold-agent
```

It prints each badge it claims and, at the end, the agent's GRC721 badges, such
as `["S1-R9"]`. A badge already minted is skipped, so running it twice is safe.
