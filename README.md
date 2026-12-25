<div align="center">

<img src="assets/emojis/meimei_vro.png" width="128" height="128" alt="Bobby Mascot - Mei Mei" />

# Bobby Bot

**Autonomous Discord community bot, auto-moderator, and AI companion.**  
*Lightweight (<100MB RAM), fast heuristic auto-mod, multi-model AI, and Mei Mei culture.*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22.13%2B-green.svg)](https://nodejs.org/)
[![Discord.js](https://img.shields.io/badge/discord.js-v14.29-5865F2.svg)](https://discord.js.org/)

</div>

---

Bobby is a 24/7 autonomous Discord server assistant designed for low resource consumption (<100MB RAM) on Discloud and VPS environments. It supports slash commands, `!` and `?` prefixes, direct conversational `@Bobby` mentions and dedicated auto-response channels.

## Demo

Simulated `#general` chat — three members ping `@Bobby`, Bobby answers in character with the Mei Mei / Tole Tole emojis. Recorded offline, zero tokens:

![Bobby chatting in #general with Mei Mei emojis](docs/assets/demo.gif)

### Owner controls

No dashboard needed — Bobby's admin side lives in Discord. `!config`, `!remember`, `!slowmode`, `!mode`, all from `#bot-admin`:

![Bobby owner commands in #bot-admin](docs/assets/admin-demo.gif)

Prefer the terminal? The same commands run against in-memory fixtures. No Discord connection, no tokens:

```bash
npm install
npm run demo
```

---

## Mascot & Custom Emojis

Bobby embraces the Mei Mei (Tole Tole cat) culture and comes bundled with 15 server emojis located in [`assets/emojis/`](assets/emojis/):

| Emote | Name | Emote | Name | Emote | Name |
| :---: | :--- | :---: | :--- | :---: | :--- |
| <img src="assets/emojis/meimei_vro.png" width="44" height="44" alt="meimei_vro" /> | `meimei_vro` | <img src="assets/emojis/meimei_stare.png" width="44" height="44" alt="meimei_stare" /> | `meimei_stare` | <img src="assets/emojis/meimei_crochat.png" width="44" height="44" alt="meimei_crochat" /> | `meimei_crochat` |
| <img src="assets/emojis/meimei_burrito.png" width="44" height="44" alt="meimei_burrito" /> | `meimei_burrito` | <img src="assets/emojis/meimei_shock.png" width="44" height="44" alt="meimei_shock" /> | `meimei_shock` | <img src="assets/emojis/meimei_polite.png" width="44" height="44" alt="meimei_polite" /> | `meimei_polite` |
| <img src="assets/emojis/meimei_wig.png" width="44" height="44" alt="meimei_wig" /> | `meimei_wig` | <img src="assets/emojis/meimei_water.png" width="44" height="44" alt="meimei_water" /> | `meimei_water` | <img src="assets/emojis/meimei_petted.png" width="44" height="44" alt="meimei_petted" /> | `meimei_petted` |
| <img src="assets/emojis/meimei_sink.png" width="44" height="44" alt="meimei_sink" /> | `meimei_sink` | <img src="assets/emojis/meimei_frogs.png" width="44" height="44" alt="meimei_frogs" /> | `meimei_frogs` | <img src="assets/emojis/meimei_owl.png" width="44" height="44" alt="meimei_owl" /> | `meimei_owl` |
| <img src="assets/emojis/meimei_devil.png" width="44" height="44" alt="meimei_devil" /> | `meimei_devil` | <img src="assets/emojis/meimei_cartoon.png" width="44" height="44" alt="meimei_cartoon" /> | `meimei_cartoon` | <img src="assets/emojis/meimei_held.png" width="44" height="44" alt="meimei_held" /> | `meimei_held` |

---

## Features

### Moderation & Protection
- **Discipline:** `!warn`, `!warnings`, `!clearwarns`, `!history`, `!timeout`, `!untimeout`, `!kick`, `!ban`, `!unban`, `!softban`, `!nick`.
- **Warning Escalation:** On by default: 3 warnings give a 60-minute timeout. Change it with `!escalation set <warnings> <timeout|kick|ban> [minutes]`, or turn it off with `!escalation off`.
- **Mod Log:** `!modlog #channel` records what Bobby and staff do: warns, kicks, bans, timeouts, purges, and every change the AI makes. Bobby needs `View Audit Log` to include actions staff take directly in Discord.
- **Confirm Buttons:** When you ask the AI for something destructive (bans, deleting channels or roles), it waits for you to press Confirm. Timeouts and single message deletions run right away.
- **Channel Controls:** `!say [#channel] <message>` (also `!send`, `!tell`), `!purge <1-100>`, `!slowmode <secs|off>`, `!lock`, `!unlock`, `!hide`, `!unhide`, `!nuke`.
- **Emergency Lockdown:** `!lockdown` and `!unlockall` for server-wide emergency response.
- **Fast Heuristic Auto-Mod:** Sub-millisecond mass-mention and spam flood dampening without consuming LLM API calls.
- **Permission Auditing:** `!audit` checks administrator privileges, orphan roles, and role hierarchy safety.

### Community Automation
- **Custom Tags:** `!tag <name>`, `!tag add <name> <content>`, `!tag edit`, `!tag delete`, `!tags` with usage counters.
- **Suggestions & Voting:** `!suggest <text>`, staff `!approve <id> [reason]`, and `!deny <id> [reason]` with dynamic embed updates.
- **Ticket System:** `!ticket [reason]` opens private channels for user and staff; `!close` archives; `!transcript` exports text logs.
- **Crash-Resilient Giveaways:** `!gway <time> <winners> <prize>` with human time formats (`30m`, `2h`, `1d`), live reactions, automatic winner selection, and `!reroll`. Restarts automatically resume active giveaways.
- **Starboard:** `!starboard setup <#channel> [threshold]` and `!starboard off` tracks star reactions and posts pinned highlights.

### Server & Reaction Roles
- **Native Reaction Roles:** Instant role self-assignment on emoji reaction (supports batch mapping).
- **Server Timezone:** `!timezone set <zone>` (also `!tz`) locks server timezone for autonomous chatter and time formatting.
- **Server Backup & Restore:** `!backup` exports complete configuration (welcome settings, auto-roles, reaction roles, server memories) as JSON. `!restore` imports backups instantly.
- **Server & User Info:** `!serverinfo`, `!channelinfo`, `!userinfo`, `!avatar`, `!members`, `!roles`, `!roleinfo`.
- **Custom Emojis:** `!emojis`, `!enlarge <emoji>`, `!addemoji <name> <url>`, and `!tole` quotes.

### AI Superpowers & Games
- **Interactive AI Trivia:** `!trivia [topic]` generates AI multiple-choice trivia with clickable buttons, countdown timers, explanations, and score tracking (+10 pts).
- **AI Riddle Challenge:** `!riddle [theme]` generates poetic riddles with automated 25-second chat hints and answer detection (+15 pts).
- **Server Game Leaderboard:** `!leaderboard` (also `!triviastats`) ranks top trivia and riddle champions per server.
- **Per-Guild Provider Switcher:** `!model [name]` and `/apiconfig` (keeps your key private) let the bot owner switch models and providers (DeepSeek, OpenAI, OpenRouter) per server without restarting.
- **Discussion Summarizer:** `!summarize [#channel] [count]` (or `!tldr`) extracts bullet-point summaries of recent channel discussions.
- **Multi-Language Translation:** `!translate <lang> <text>` (or `!tr`) translates messages while preserving Discord formatting and mentions.
- **AI Modmail Triage:** Incoming user DMs are forwarded to a staff channel with structured AI triage cards (severity, category, summary, suggested actions). People who share several servers with Bobby pick one first. Staff answer with `!reply <userId> <message>`.
- **Dedicated Auto-Response Channel:** `!aichannel #channel` lets Bobby respond to every message in a designated channel without requiring pings.
- **Random Contextual Chatter:** `!chatter set [#ch] <count> <startTime> <endTime>` (e.g. `!chatter set #general 2 10am 11pm`) makes Bobby read chat context and drop casual, human-like comments within specified daily hours in the server's local timezone.
- **Burst Debounce & Abstract Synthesis:** In auto-chat channels, rapid-fire messages from the same user are buffered (~1.8s) and synthesized into a single coherent prompt before running the agent. Direct `@Bobby` mentions and replies execute immediately with zero delay.

---

## Command Reference

The most-used commands also exist as slash commands; type `/` to see the ones you can use.

| Category | Commands |
| :--- | :--- |
| **Moderation** | `!say`, `!warn`, `!warnings`, `!clearwarns`, `!history`, `!timeout`, `!untimeout`, `!kick`, `!ban`, `!unban`, `!softban`, `!nick`, `!modlog`, `!escalation`, `!purge`, `!slowmode`, `!lock`, `!unlock`, `!hide`, `!unhide`, `!nuke`, `!lockdown`, `!unlockall` |
| **Community** | `!tag`, `!tags`, `!suggest`, `!approve`, `!deny`, `!ticket`, `!close`, `!transcript`, `!gway`, `!reroll`, `!starboard` |
| **Server & Roles** | `!roles`, `!roleinfo`, `!giverole`, `!takerole`, `!emojis`, `!enlarge`, `!addemoji`, `!serverinfo`, `!channelinfo`, `!members`, `!audit`, `!config`, `!timezone`, `!backup`, `!restore` |
| **Utility & Fun** | `!trivia`, `!riddle`, `!leaderboard`, `!remind`, `!poll`, `!choose`, `!math`, `!userinfo`, `!avatar`, `!roll`, `!flip`, `!8ball`, `!tole` |
| **AI & Chat** | `!summarize`, `!translate`, `!modmail`, `!reply`, `!aichannel`, `!chatter`, `!ask`, `!model`, `!apiconfig`, `!mode`, `!remember`, `!recall`, `!memories`, `!forget`, `!about` |

---

## Installation & Setup

### Prerequisites
- Node.js 22.13 or newer (Bobby uses the built-in SQLite)
- A Discord Bot Token from [Discord Developer Portal](https://discord.com/developers/applications) with:
  - **Message Content Intent** (Privileged)
  - **Server Members Intent** (Privileged)
- Invite the bot with the `bot` and `applications.commands` scopes

### 1. Clone & Install
```bash
git clone https://github.com/walsoup/bobby-bot.git
cd bobby-bot
npm install
```

### 2. Configure Environment
Copy the example environment file:
```bash
cp .env.example .env
```
Fill in your credentials:
```env
DISCORD_BOT_TOKEN=your_bot_token_here
OWNER_DISCORD_ID=your_discord_user_id

OPENAI_API_KEY=your_api_key_here
OPENAI_MODEL=deepseek/deepseek-chat
OPENAI_BASE_URL=https://openrouter.ai/api/v1
```

### 3. Run Verification Tests
```bash
npm test
```
Tests use a temporary data folder and a fake AI server, so they need no token and never touch `data/`.

### 4. Start the Bot
```bash
npm start
```

---

## Data

Server settings live in `data/bobby.db` (SQLite). An existing `data/settings.json` is imported on the first start and left untouched. Each start also writes `data/bobby.backup.db`, which Bobby restores from if the main database is damaged. Set `BOBBY_DATA_DIR` to store it elsewhere.

---

## Deployment (Discloud)

Bobby includes a production [`discloud.config`](discloud.config) configured for a 100MB RAM container:

```ini
NAME=BobbyBot
TYPE=bot
MAIN=src/index.js
RAM=100
AUTORESTART=false
VERSION=latest
APT=tools
```

To create a Discloud upload package:
```bash
tar -a -c -f bobby-bot.zip src assets package.json package-lock.json discloud.config .discloudignore
```
Upload `bobby-bot.zip` directly to Discloud via dashboard or CLI, and set your environment variables in the Discloud panel.

> ⚠️ **Never zip `.env` or `data/` into reusable archives.** Do not include `.env` (bot token, API keys), `data/settings.json` or `data/*.db` (per-guild provider keys and server settings) in any archive you share, commit, or reuse for another deployment — anyone with that zip has full control of your bot. If you must deploy with them, keep the archive private, upload it only to your own Discloud account, and delete local copies immediately afterwards.

---

## License

[MIT](LICENSE)
