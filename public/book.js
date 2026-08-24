// book.js — "Minecraft AI Bot: How It Works" documentation reader
// Data-driven: renders the sidebar TOC and swaps article content on click.
(function () {
    'use strict';

    var BOOK = {
        title: 'Minecraft AI Bot',
        subtitle: 'How the bot works \u2014 feature by feature',
        chapters: [
            {
                id: 'c1', num: 1, title: 'Getting Started',
                sections: [
                    { id: 's1-0', title: '1.0. Overview', html: p('This chapter gets you from a fresh clone to a live bot walking around a Minecraft world. The project is a <code class="doc-code">mineflayer</code> bot ("Zara") driven by an LLM brain, wrapped in a desktop app.') +
                        ul(['<b>Node process</b> \u2014 the bot itself (<code class="doc-code">src/bot.js</code>) plus its dashboard server.',
                            '<b>Web dashboard</b> \u2014 control panel served at <code class="doc-code">http://localhost:3000</code>.',
                            '<b>Desktop shell</b> \u2014 Tauri window that hosts the dashboard and manages windows/menus.']) },
                    { id: 's1-1', title: '1.1. What the Bot Is', html: p('Zara is a survival Minecraft agent. It connects to a server as a player, keeps an internal picture of the world, and decides what to do next through two cooperating systems: an LLM that understands natural-language requests and plans high-level steps, and a rule-based survival brain that reacts instantly to danger between LLM calls.') +
                        ul(['<b>Reactive layer:</b> <code class="doc-code">src/brain/cortex.js</code> features an advanced Multi-Tier Adaptive Tick System (150 ms micro-ticks, 300\u20132500 ms tactical ticks, 8 s strategic ticks with server TPS lag compensation & preemption) to keep the bot alive.',
                            '<b>Deliberate layer:</b> chat commands are decomposed by the LLM into action steps executed one by one.',
                            '<b>Learning layer:</b> every outcome is scored; lessons are stored in a local vector database and Q-values steer future choices.']) },
                    { id: 's1-2', title: '1.2. Running It', html: p('All configuration lives in <code class="doc-code">.env</code>. Key fields read by <code class="doc-code">src/bot.js</code> via <code class="doc-code">envValue()</code>:') +
                        table(['Variable', 'Meaning'], [
                            ['PROVIDER / LLM_API_BASE / LLM_MODEL', 'Which OpenAI-compatible LLM to use (openrouter default, openai, ollama, groq, lmstudio\u2026)'],
                            ['MODEL_KEY / OPENROUTER_API_KEY', 'API key for the provider'],
                            ['AI_AUTONOMY', 'Enable self-directed behaviour'],
                            ['AI_AUTONOMY_MODE', '<code class="doc-code">llm</code> or <code class="doc-code">rl</code> decision source'],
                            ['AI_AUTONOMY_INTERVAL_MS', 'Autonomy cooldown (default 45000)'],
                            ['PERSONA', 'Personality prompt injected into the system message'],
                            ['MC_HOST / MC_PORT / MC_VERSION', 'Target Minecraft server'],
                            ['OWNER_USERNAME', 'Only this player can command the bot'],
                            ['MC_TASK', 'Optional benchmark task run on start']]) +
                        p('Start paths: <code class="doc-code">bat/start.bat</code> (dashboard + bot), <code class="doc-code">bat/tauri-dev.bat</code> / <code class="doc-code">bat/app.bat</code> (desktop build). In production the Tauri shell spawns Node running <code class="doc-code">src/bot.js</code> itself and kills it when the main window closes.') },
                    { id: 's1-3', title: '1.3. Talking to the Bot', html: p('Chat is gated: only <code class="doc-code">OWNER_USERNAME</code> may command the bot. Messages starting with <code class="doc-code">!</code> are commands; everything else goes through canned chat replies (<code class="doc-code">brain/chat.js</code>).') +
                        ul(['<b>Instant commands</b> \u2014 handled by regex in <code class="doc-code">brain.tryHandle()</code> before any LLM call: eat, attack, craft, gear up, mine, collect, follow, hunt drops.',
                            '<b>Built-ins</b> \u2014 <code class="doc-code">!help !stop !status !reset !commands !autonomy on|off|status</code>.',
                            '<b>Natural language</b> \u2014 anything else reaches the LLM pipeline (\u00a73.3), which returns a JSON plan executed step-by-step.']) }
                ]
            },
            {
                id: 'c2', num: 2, title: 'Architecture & Repository Map',
                sections: [
                    { id: 's2-0', title: '2.0. Overview', html: p('Three processes cooperate: the bot, the dashboard backend, and the desktop shell. This chapter maps which file does what so later chapters have anchors.') },
                    { id: 's2-1', title: '2.1. The Three Layers', html: ul(['<b><code class="doc-code">src/bot.js</code></b> \u2014 mineflayer agent + LLM integration. Owns the game connection.',
                        '<b><code class="doc-code">src/dashboard/server.js</code></b> \u2014 Express + Socket.IO panel on port 3000; streams logs/state, exposes the REST API (knowledge base, structures, RL config).',
                        '<b><code class="doc-code">src-tauri/src/lib.rs</code></b> \u2014 frameless desktop window loading the dashboard; custom titlebar, context menu, knowledge popup window; spawns/kills the Node process.']) +
                        p('Communication: Socket.IO events (<code class="doc-code">log</code>, <code class="doc-code">state</code>, <code class="doc-code">start-bot</code>, <code class="doc-code">save-settings</code>, <code class="doc-code">command</code>, <code class="doc-code">stop</code>) flow between UI and bot; Tauri talks to the webview through invoke commands.') },
                    { id: 's2-2', title: '2.2. Repository Map', html: table(['Path', 'Role'], [
                        ['<code class="doc-code">src/bot.js</code>', 'Entry point: config, plugins, chat pipeline, LLM planning, autonomy loop'],
                        ['<code class="doc-code">src/llm/actionDocs.js</code>', 'Action catalog registry: docs generation, embedding retrieval, grammar validation + typo repair'],
                        ['<code class="doc-code">src/llm/newAction.js</code>', '<code class="doc-code">!code</code> model-written JavaScript sandbox (lint \u2192 vm execution \u2192 feedback loop)'],
                        ['<code class="doc-code">src/vision/vision.js</code>', 'Headless first-person screenshots + textual scene description fallback (<code class="doc-code">!look</code>)'],
                        ['<code class="doc-code">src/hub/manager.js</code> / <code class="doc-code">client.js</code>', 'Multi-agent hub: spawns named bot processes, tracks sockets, relays bot\u2194bot messages'],
                        ['<code class="doc-code">src/config/settingsSpec.js</code>', 'Declarative settings validation/coercion driving every dashboard save'],
                        ['<code class="doc-code">scripts/runEval.js</code>', 'Benchmark runner: executes task files, collects scored results'],
                        ['<code class="doc-code">profiles/*.json</code>', 'Persona + tuning presets (survival / builder / assistant)'],
                        ['<code class="doc-code">evals/*.json</code> \u00b7 <code class="doc-code">experiments/results/</code>', 'Task definitions and machine-readable benchmark results'],
                        ['<code class="doc-code">src/worldState.js</code>', 'Formatted world snapshot fed to the LLM'],
                        ['<code class="doc-code">src/utils.js</code>', 'Tool selection, safe digging, drop collection, JSON extraction'],
                        ['<code class="doc-code">src/utils/pathfinderHooks.js</code>', 'Movement cost hooks, stall detection, door handling'],
                        ['<code class="doc-code">src/actions/</code>', 'Executable actions registered on <code class="doc-code">bot.executeAction</code>'],
                        ['<code class="doc-code">src/brain/</code>', 'Survival brain: cortex, combat + tactics, defense, eating, hunting/breeding, fishing, homebase, durability, crafting, mining, memory, RL'],
                        ['<code class="doc-code">src/tasks/</code>', 'Task trees, NL decomposition, benchmark tasks, recovery'],
                        ['<code class="doc-code">src/biom/</code>', 'Per-biome survival plans and risk flags'],
                        ['<code class="doc-code">src/cook/</code>', 'Furnace/smoker cooking controller'],
                        ['<code class="doc-code">src/library/</code>', 'Skills callable by the LLM, game-data lookups, blueprints'],
                        ['<code class="doc-code">src/providers/index.js</code>', '15+ LLM providers normalized to OpenAI-style APIs'],
                        ['<code class="doc-code">src/dashboard/</code>', 'HTTP API + Socket.IO + static UI'],
                        ['<code class="doc-code">public/</code>', 'Dashboard page, knowledge reader, assets'],
                        ['<code class="doc-code">memory_db/</code>', 'Vector index, shortId map, Q-table, critic lessons'],
                        ['<code class="doc-code">assets/</code>', 'Texture atlas used by the inventory/crafting UI'],
                        ['<code class="doc-code">templates/</code>', 'User-uploaded structure blueprints']]) }
                ]
            },
            {
                id: 'c3', num: 3, title: 'Bot Core & Lifecycle',
                sections: [
                    { id: 's3-0', title: '3.0. Overview', html: p('<code class="doc-code">src/bot.js</code> (~1400 lines) wires everything together: it creates the mineflayer bot, attaches the brain, routes chat, plans with the LLM, runs autonomy when idle, and survives disconnects.') },
                    { id: 's3-1', title: '3.1. Creating the Bot & Plugins', html: p('In <code class="doc-code">createBot()</code> the bot is built with these plugins:') +
                        ul(['<code class="doc-code">mineflayer-pathfinder</code> \u2014 navigation (see Chapter 9)',
                            '<code class="doc-code">mineflayer-pvp</code>, <code class="doc-code">mineflayer-armor-manager</code>, <code class="doc-code">mineflayer-tool</code> \u2014 fighting/gear',
                            '<code class="doc-code">mineflayer-auto-eat</code> \u2014 configured at spawn (startAt 14, saturation priority) as a last-resort safety net',
                            'Custom override of <code class="doc-code">bot.digTime</code> forcing <code class="doc-code">isInWater=false</code> so digging underwater is not refused']) +
                        p('On <code class="doc-code">spawn</code>: Movements tuned (canSwim/sprint), <code class="doc-code">bot.executeAction = createExecutor(bot)</code> attached, library registries initialized (<code class="doc-code">libraryData.init</code>, <code class="doc-code">miningRules.init</code>, <code class="doc-code">itemNameResolver.init</code>), then <code class="doc-code">brain.init(bot,{owner})</code>, bed-spawn memory hooks (<code class="doc-code">sleep</code> records the position, <code class="doc-code">respawn</code> walks home \u2014 see 5.3c), <code class="doc-code">pathfinderHooks.applyHooks(bot)</code>, HUD tracker, <code class="doc-code">memory.init(bot)</code>, <code class="doc-code">recovery.setupAutoRecovery</code> + snapshot restore, and <code class="doc-code">modes.startModesLoop</code>.') },
                    { id: 's3-2', title: '3.2. Chat Pipeline & Commands', html: p('The <code class="doc-code">chat</code> event handler filters self-messages, gates on owner, bumps the stale-generation sequence counter, then splits:') +
                        ol(['Non-command text \u2192 <code class="doc-code">brain.chat.tryHandleChat()</code> canned replies with cooldowns.',
                            '<code class="doc-code">!</code> commands \u2192 <code class="doc-code">handleCommand()</code>: built-ins first (<code class="doc-code">!help !stop !status !reset !commands !autonomy</code>, plus vision <code class="doc-code">!look</code> \u2014 Ch 19 \u2014 and <code class="doc-code">!code</code> \u2014 Ch 17), then <code class="doc-code">brain.tryHandle()</code> regex interceptors (instant, no LLM), else full LLM path.',
                            'Dashboard terminal \u2192 socket <code class="doc-code">command</code> event re-emitted as owner chat or run via <code class="doc-code">bot.chat()</code>.']) },
                    { id: 's3-3', title: '3.3. The LLM Brain (askAI)', html: p('When no interceptor matches, <code class="doc-code">askAI()</code> runs. Steps:') +
                        ol(['<b>Compact history:</b> when the conversation exceeds 20 entries the oldest overflow is <b>summarized by the LLM into a rolling memory note</b> (injected every turn) instead of being dropped; raw turns are archived to <code class="doc-code">memory_db/histories/&lt;date&gt;.jsonl</code> (Ch 16).',
                            'Push user message + a status diff (<code class="doc-code">hudTracker.generateDiff()</code>) into history; capture the incoming-message sequence number for the stale guard.',
                            'Retrieve related memories via <code class="doc-code">memory.searchRelevant(msg, 5)</code> (location-biased for where/home questions); crafting questions get official recipe knowledge appended.',
                            '<b>Retrieve action docs:</b> embedding + keyword ranking picks only the actions relevant to this request (<code class="doc-code">RELEVANT_ACTIONS_COUNT</code>, default 10) plus an always-shown core set \u2014 injected in a per-turn <code class="doc-code">[CONTEXT]</code> system message instead of a giant static catalog (Ch 16).',
                            '<code class="doc-code">callChatCompletion()</code> POSTs with strict JSON schema; if the provider rejects structured output it transparently retries without it. Every call records token usage per slot and can log full request/response pairs (<code class="doc-code">LOG_ALL_PROMPTS</code>).',
                            '<b>Stale guard:</b> if a newer player message arrived while generating, the response is discarded silently.',
                            '<b>Grammar validation + self-repair:</b> the plan is validated against the action registry (typo-repaired item/block names via Levenshtein vs the game registry, unknown-action suggestions, count clamping); serious issues trigger one automatic LLM correction round trip (Ch 16).',
                            'Parse response: apply <code class="doc-code">manage_memories</code> ops, wrap into a TaskNode tree, execute via <code class="doc-code">coder.execute(bot, () =&gt; treeExecutor.run(root))</code>; failures feed back into conversation history.']) +
                        p('A repeat-loop guard in the executor blocks the exact same plan re-fired 4\u00d7 within 30 s (<code class="doc-code">repeat_loop_detected</code>).') },
                    { id: 's3-4', title: '3.4. Autonomy Mode', html: p('When enabled (<code class="doc-code">!autonomy on</code> or .env), <code class="doc-code">runAIAutonomy()</code> fires on a cooldown (<code class="doc-code">AI_AUTONOMY_INTERVAL_MS</code>) whenever the bot is idle:') +
                        ul(['<b>Mode <code class="doc-code">rl</code></b> \u2014 <code class="doc-code">rlEngine.selectAction()</code> picks from learned Q-values; <code class="doc-code">executeRLAction()</code> runs it directly; result scored by rlCritic.',
                            '<b>Mode <code class="doc-code">llm</code></b> \u2014 AUTONOMY_PROMPT receives world state + cortex status + readiness report (<code class="doc-code">goalReadiness.buildAutonomyReadiness</code>); the reply passes <code class="doc-code">sanitizeAutonomyAction()</code> (allow-list: chat/collect/chop_tree/gather_wood/mine/craft/farm_cycle/\u22645-step sequence with caps) and a preflight <code class="doc-code">goalReadiness.evaluateActionReadiness()</code> check before execution.']) },
                    { id: 's3-5', title: '3.5. Crash Recovery & Reconnect', html: p('<code class="doc-code">tasks/recovery.js</code> saves <code class="doc-code">recovery_snapshot.json</code> (conversation history, autonomy history, current goal, coords) on errors/kicks/SIGINT. On next spawn, snapshots younger than 10 minutes restore state and emit a synthetic "you disconnected \u2026 resume" chat so the bot continues its goal.') +
                        p('Disconnects: <code class="doc-code">\u0027end\u0027</code> \u2192 <code class="doc-code">brain.shutdown()</code> + <code class="doc-code">scheduleReconnect(5000)</code>; duplicate-login kicks wait 15 s; reconnecting only happens if the dashboard started the bot. Resumable goals (build_house, fill, mine, chop_tree, farm_cycle\u2026) are stored in <code class="doc-code">pendingResumeTask</code>.') }
                ]
            },
            {
                id: 'c4', num: 4, title: 'Decision Engine: Cortex',
                sections: [
                    { id: 's4-0', title: '4.0. Overview', html: p('<code class="doc-code">src/brain/cortex.js</code> features an advanced Multi-Tier Adaptive Tick System (Micro, Tactical, and Strategic Ticks) with server TPS lag compensation, spike-damage sifting (<code class="doc-code">dH/dt</code>), priority lock preemption, and real-time diagnostic telemetry.') },
                    { id: 's4-1', title: '4.1. Multi-Tier Adaptive Ticking & TPS Lag Compensation', html: ul([
                        '<b>Micro-Ticks (150 ms):</b> Ultra-fast reactive loop for hazard monitoring (drowning, lava, spike damage, emergency lock preemption).',
                        '<b>Tactical Ticks (300\u20132500 ms):</b> Main decision loop evaluating situation score, candidate actions, and executing winner under lock.',
                        '<b>Strategic Ticks (8000 ms):</b> Low-frequency background maintenance (inventory cleanup, persistent goal management, biome relocation).',
                        '<b>TPS & Lag Compensation:</b> Automatically measures server physics tick rate to derive estimated TPS (0.5\u201320) and a <code class="doc-code">lagFactor</code> multiplier scaling tick intervals and action timeouts during server lag spikes.',
                        '<b>Priority Matrix:</b> <code class="doc-code">PRIORITIES</code> range from idle 10 \u2192 gather 25 \u2192 upgrade 30 \u2192 eat_normal 40 \u2192 eat_urgent 60 \u2192 combat 75 \u2192 flee 85 \u2192 swim 90 \u2192 stuck_recovery 100.'
                    ]) },
                    { id: 's4-2', title: '4.2. Situation Assessment & Spike-Damage Sifting', html: p('<code class="doc-code">assessSituation()</code> computes a 0\u2013100 survival score from weighted inputs, combined with continuous health loss rate tracking (<code class="doc-code">dH/dt</code>):') +
                        table(['Signal', 'Weight', 'Source'], [
                            ['Health', '30', 'bot.health + dH/dt spike detection'],
                            ['Hunger', '20', 'bot.food'],
                            ['Threat', '25', '<code class="doc-code">mineBrain.scanThreatLevel().winProbability</code>'],
                            ['Armor', '10', '<code class="doc-code">getArmorScore()</code>'],
                            ['Weapon', '10', '<code class="doc-code">attackBrain.pickBestWeapon()</code>'],
                            ['Environment', '5', 'biome risk flags + inventory pressure (<code class="doc-code">inventoryManager.getInventoryPressure()</code>)']]) +
                        p('If health drops rapidly (\u2265 4 HP lost in < 1 second), <code class="doc-code">healthSpikeEmergency</code> triggers an immediate micro-tick preemption override.') },
                    { id: 's4-3', title: '4.3. Candidate Actions', html: p('<code class="doc-code">selectAction()</code> assembles candidates such as <code class="doc-code">death_recovery</code>, <code class="doc-code">collect_dropped_items</code>, <code class="doc-code">swim_safety/reach_shore</code>, <code class="doc-code">creeper_evac</code>, <code class="doc-code">flee_and_eat</code>, <code class="doc-code">combat</code>, <code class="doc-code">eat_emergency/eat_critical</code>, <code class="doc-code">equip_torch_night</code>, <code class="doc-code">night_safety</code> (sleep/place/<b>craft</b> bed \u2014 wool resolves from string; builds shelter instead in Nether/End), <code class="doc-code">procure_food</code> (craft \u2192 cook \u2192 hunt fallback chain), <code class="doc-code">hunt</code> (priority 30: hungry \u226412 food, healthy, no threats, animals near; ecology-guarded so species below 6 nearby get bred instead of killed), <code class="doc-code">fish</code> (priority 28: same hunger gate but zero land animals and water within 24), <code class="doc-code">craft_tools</code>/<code class="doc-code">upgrade_tools</code> (logs\u2192planks\u2192sticks\u2192table\u2192wooden pick\u2192cobble\u2192stone\u2192iron\u2192diamond), <code class="doc-code">starter_build</code> (builds the <code class="doc-code">home</code> blueprint and remembers "Starter Base"), <code class="doc-code">craft_armor/shield</code>, <code class="doc-code">gather_resources</code>, <code class="doc-code">cook_food</code>, <code class="doc-code">farm</code>, and <code class="doc-code">ai_supervisor</code> (LLM autonomy hand-off) ending in <code class="doc-code">idle</code> behaviors.') },
                    { id: 's4-4', title: '4.4. Preemption, RL & Telemetry Diagnostics', html: p('Lock acquisition (<code class="doc-code">acquireLock</code>) supports instant priority preemption: higher-priority incoming actions abort running lower-priority actions, stop pathfinding, and trigger <code class="doc-code">AbortController</code> signals.') +
                        p('Around each action, the tick takes an RL snapshot (<code class="doc-code">rlCritic.takeSnapshot</code>), executes, then records the experience (<code class="doc-code">recordExperience</code>) whose reward updates the Q-table (<code class="doc-code">rlEngine.updateQValue</code>) and tunes exploration (<code class="doc-code">recommendEpsilon</code>).') +
                        p('Comprehensive telemetry is returned by <code class="doc-code">getStatus()</code> including estimated server <code class="doc-code">tps</code>, <code class="doc-code">lagFactor</code>, <code class="doc-code">avgTickMs</code>, <code class="doc-code">microTicks</code>, <code class="doc-code">tacticalTicks</code>, <code class="doc-code">strategicTicks</code>, <code class="doc-code">preemptionCount</code>, <code class="doc-code">deltaHealthRate</code>, and a ring buffer of recent <code class="doc-code">tickHistory</code>.') }
                ]
            },
            {
                id: 'c5', num: 5, title: 'Survival Behaviors',
                sections: [
                    { id: 's5-0', title: '5.0. Overview', html: p('Each file in <code class="doc-code">src/brain/</code> is a specialist the cortex can call. They share the vocabulary of threats, food values, tool tiers and recipes defined in their lookup tables.') },
                    { id: 's5-1', title: '5.1. Combat Engine \u2014 attack.js + tactics.js', html: p('<code class="doc-code">startAttack(bot, target, options)</code> runs an internal 550 ms loop handling approach/strafe, tunneling toward buried targets (<code class="doc-code">digTowardTarget</code>), bow aim prediction (<code class="doc-code">predictTargetPosition/fireRanged</code>), retreat below 7 HP that forces eating, auto-retarget on slime splits, taunt lines, and a 20 s timeout. Weapon scoring lives in <code class="doc-code">WEAPON_DB</code> + <code class="doc-code">rankWeapons/pickBestWeapon/equipBestWeapon</code>.') +
                        ul(['<b>Tactics layer (tactics.js):</b> engagement profiles per mob (shooter/explosive/melee/axe-wielder); reactive shield timing \u2014 raised only when a projectile is detected in flight toward the bot (velocity-vector scan) or a creeper is about to blow, never while walking (blocking = sneak speed + no swinging); axe wielders (vindicator, piglin brutes, axe players) skip turtling because their hits disable shields for 5 s.',
                            '<b>Creeper hit-and-run:</b> one strike then auto-backpedal past blast range so the 1.5 s fuse drops; if cornered at \u22644.5 blocks it faces the creeper and shields the explosion.',
                            '<b>Loadout:</b> <code class="doc-code">ensureCombatLoadout</code> equips the shield off-hand + strongest owned armor per slot at fight start and every 8th tick; <code class="doc-code">combatReport</code> shows weapon/shield/armor ranks.']) },
                    { id: 's5-2', title: '5.2. Auto-Defense \u2014 defance.js', html: p('Event-driven retaliation. <code class="doc-code">startAutoDefance()</code> hooks <code class="doc-code">health</code>, <code class="doc-code">entityHurt</code>, <code class="doc-code">entityGone</code>, <code class="doc-code">death</code>. On damage, <code class="doc-code">handleIncomingAttack()</code> identifies the attacker (<code class="doc-code">isLikelyThreat/selectAttacker</code> using <code class="doc-code">library/data.getMobInfo</code> threat ratings \u22654), ensures a weapon (<code class="doc-code">craftBrain.ensureCombatKit</code>), eats if starving, then starts an attack under the cortex lock; when the mob dies, <code class="doc-code">onEntityGone()</code> chains to the next nearby hostile.') },
                    { id: 's5-3', title: '5.3. Eating & Food \u2014 eat.js', html: p('A full <code class="doc-code">FOOD_DB</code> (hunger/saturation/harmful effects) powers <code class="doc-code">calculateEfficiency()</code> (saturation-per-hunger \u00d7 waste penalty \u00d7 safety bonus) and ranking (<code class="doc-code">rankFoods/pickBestFood/pickBestImmediateFood</code>). <code class="doc-code">eat(bot,{itemName,force,silent})</code> de-duplicates concurrent attempts (<code class="doc-code">_eatInFlight</code>) and walks a fallback chain: requested item \u2192 best food \u2192 cook first (<code class="doc-code">cook.cookBestFood</code>) \u2192 craft food (<code class="doc-code">craftFoodIfPossible</code>) \u2192 hunt (<code class="doc-code">huntPassiveFood/huntMobForDrop</code>). <code class="doc-code">startAutoEat</code> is deprecated \u2014 the cortex owns eating decisions now.') },
                    { id: 's5-3b', title: '5.3b. Hunting \u2014 hunt.js + hunting.js actions', html: p('<code class="doc-code">huntAnimals(bot,{mob,count,cook,silent,maxDurationMs})</code> kills passive animals (cow, pig, sheep, chicken, rabbit, mooshroom) for meat through <code class="doc-code">attackBrain.startAttack({allowPassive:true})</code>, collects drops per kill, optionally smelts via <code class="doc-code">cook.cookBestFood</code>, then reports gains. Exposed as actions <code class="doc-code">hunt</code>/<code class="doc-code">hunt_status</code>, instant chat (<code class="doc-code">hunt [animal] [count]</code>, <code class="doc-code">hunt status</code>) and a cortex candidate <code class="doc-code">hunt</code> (priority 30, cooldown 45 s, fires when food \u226412, healthy, no threats; procure_food keeps priority 40 for the empty-inventory case).') +
                        ul(['<b>No-overlap guarantees:</b> single-flight guard (<code class="doc-code">bot._huntState</code>); unique coordinator owner <code class="doc-code">\u0027hunt\u0027</code> renewed each iteration so combat/stuck/modes preempt cleanly; shares the one <code class="doc-code">bot._combatState</code> combat pathway; watches <code class="doc-code">bot._currentTask</code> for cancellation.',
                            '<b>Defense hand-off:</b> if auto-defense redirects combat onto a hostile mid-hunt, the hunt detects the target swap and exits WITHOUT stopping the defensive fight.',
                            '<b>Drops:</b> cow/mooshroom \u2192 raw beef (+leather), pig \u2192 porkchop, sheep \u2192 mutton (+wool), chicken \u2192 raw chicken (+feathers), rabbit \u2192 raw rabbit; cooked meats restore 5\u20138 hunger (steak/porkchop best at 8).']) },
                    { id: 's5-3c', title: '5.3c. Breeding, Fishing, Durability & Homebase', html: p('<b>Breeding (hunt.js):</b> <code class="doc-code">breedAnimals</code> feeds a pair their food (wheat\u2192cow/sheep/mooshroom, carrot/potato/beetroot\u2192pig, seeds\u2192chicken, carrot\u2192rabbit) via <code class="doc-code">activateEntity</code>; shares the hunt single-flight guard + <code class="doc-code">\u0027hunt\u0027</code> lock owner. Ecology guard: autonomous hunts (<code class="doc-code">ecologyGuard:true</code>) stop targeting species at \u22646 nearby and breed a pair instead. Instant chat: <code class="doc-code">breed [animal]</code>.') +
                        ul(['<b>Fishing (fishing.js):</b> <code class="doc-code">fishNow</code> finds sky-open water, auto-crafts a rod if needed (sticks+string), casts/reels on randomized windows, collects drops; single-flight <code class="doc-code">bot._fishingState</code> + coordinator owner <code class="doc-code">\u0027fishing\u0027</code>; cortex candidate fires when hungry, no land animals, water within 24 (priority hunt-2).',
                            '<b>Durability manager (durability.js):</b> getDurabilityPct over maxDurability/durabilityUsed; checkCombatGear swaps shield/armor below 10% for healthier spares and warns below 20%; findBestUsable picks healthy-first tools (used by farming so tilling never dies on a worn hoe); runs inside tactics.ensureCombatLoadout every 8th combat tick.',
                            '<b>Homebase (homebase.js):</b> records sleep position on the <code class="doc-code">sleep</code> event into vectra memory (survives restarts), auto-walks home after respawn, chat commands go home / set home / where is my bed; night safety now crafts a white bed from planks+wool when none exists.',
                            '<b>Crafting fixes:</b> bone_meal recipe (bone\u21923) lets bonemeal action self-supply from skeleton bones; farming auto-crafts a hoe when none usable; cook prefers smoker (auto-built from furnace+4 logs when table nearby) and ranks fuel by items-smelted-per-unit (lava bucket \u226b coal block \u226b blaze rod \u226b coal \u226b planks/stick).']) },
                    { id: 's5-4', title: '5.4. Crafting Planner \u2014 craft.js', html: p('Static <code class="doc-code">RECIPES</code> use material placeholders (<code class="doc-code">_logs/_planks/_sticks/_material</code>) resolved across tiers (<code class="doc-code">MATERIAL_TIERS</code>, wood/stone/iron/diamond/netherite). The planner <code class="doc-code">resolveDependencies(bot,item,count)</code> recursively produces ordered steps from the virtual inventory \u2014 including coal\u2194charcoal fallback and smelting detection. The dashboard features a Searchable Quick Crafting Panel with instant real-time recipe/ingredient filtering covering 50+ recipes across food, tools, weapons, armor, defense, blocks and farming. Recent recipe additions: <code class="doc-code">bone_meal</code> (bone\u21923), <code class="doc-code">fishing_rod</code> (3 sticks+2 string), <code class="doc-code">white_bed</code> + alias <code class="doc-code">bed\u2192white_bed</code>. On-demand tool crafting (<code class="doc-code">ensureToolForBlock</code>) automatically crafts suitable tools when required for mining; farming calls <code class="doc-code">craftBestTiered(hoe)</code> when no usable hoe exists. Execution (<code class="doc-code">craft()</code>, <code class="doc-code">executeCraftStep</code>) places temporary tables/furnaces (<code class="doc-code">ensureCraftingTable, trackTemporaryStation</code>) and cleans them up afterwards. Convenience: <code class="doc-code">gearUp(), ensureCombatKit(), ensureWeapon(), ensureArmor(), ensureToolForBlock(), craftBestTiered(), craftReport()</code>.') },
                    { id: 's5-5', title: '5.5. Mining Brain & Environment-Aware Block Breaking \u2014 mine.js & utils.js', html: p('Two jobs: threat assessment and context-aware block breaking. <code class="doc-code">scanThreatLevel(bot)</code> combines <code class="doc-code">MOB_LETHALITY</code> \u00d7 distance factors vs own combat power into threat levels.') +
                        p('<b>Tool Pointing & Ranking System (<code class="doc-code">rateToolForBlock / rankInventoryToolsForBlock</code>):</b>') +
                        ul(['<b>Numeric Scoring Formula:</b> Evaluates every item in inventory relative to target block based on Tool Category Accuracy (+1000/2500 pts), Material Tier Level (+100/level), Drop Tier Enforcement (-4000 pts if too weak), Durability Protection, and Enchantments.',
                            '<b>Automatic Level Ranking:</b> Tree cutting always ranks and equips the highest level Axe available (Netherite > Diamond > Iron > Stone > Wood). Ore/stone mining always ranks and equips the highest level Pickaxe.',
                            '<b>Normal Mode:</b> Maximizes drop rates and tool durability efficiency with on-demand tool crafting (<code class="doc-code">ensureToolForBlock</code>).',
                            '<b>Emergency Mode:</b> Triggers on drowning ($O_2 < 12$), lava, low health ($\le 6$), or active combat. Bypasses drop requirements and tool checks to dig instantly with any held item or bare hands for immediate survival.']) },
                    { id: 's5-6', title: '5.6. Water Safety & Stuck Watchdog', html: p('<code class="doc-code">swim.js</code>: <code class="doc-code">isWaterlogged/isDrowningRisk/swimToSafety(bot,{radius})</code> pathfinds to dry land or surfaces the bot mid-combat.') +
                        p('<code class="doc-code">stuck.js</code> polls every 2 s with a condition\u2192recovery table: lava(1), suffocation(2), void fall(3), drowning(4), hole(5) \u2014 tower up with <code class="doc-code">findTowerBlock/equipTowerBlock</code> \u2014 open pit(6), pathfinder loop(7) \u2014 pause/resume + saved-goal retry, emitting <code class="doc-code">stuckRecovered/stuckGiveUp</code>.') },
                    { id: 's5-7', title: '5.7. Support Modules', html: ul(['<b><code class="doc-code">modeController.js / modes.js</code></b> \u2014 500 ms loop registering <code class="doc-code">self_preservation</code> (prio 90, drown-jump) and <code class="doc-code">self_defense</code> (prio 80, hostile within 5 blocks \u2192 equip + attack).',
                        '<b><b><code class="doc-code">goalReadiness.js</code></b> \u2014 <code class="doc-code">getCraftReadiness/getBuildReadiness/evaluateActionReadiness</code> compute missing materials so autonomy avoids doomed plans.',
                        '<b><b><code class="doc-code">hudTracker.js</code></b> \u2014 markdown [STATUS UPDATE] diffs (health/food deltas, movement, inventory changes, biome change) injected into prompts.',
                        '<b><code class="doc-code">inventoryManager.js</b></b> \u2014 keep-lists and reserved amounts (torches 16, cobblestone 32); <code class="doc-code">getInventoryPressure()</code> flags cleanup at \u22644 empty slots; <code class="doc-code">cleanupInventory()</code> automatically drops low-value disposable items when slots fill up.',
                        '<b><code class="doc-code">miningRules.js</b></b> \u2014 Tool Pointing & Ranking System (<code class="doc-code">rateToolForBlock/rankInventoryToolsForBlock</code>), block\u2192tool/tier requirements (<code class="doc-code">BLOCK_TOOL_REQUIREMENTS</code>), central tool inference (<code class="doc-code">inferBlockToolType()</code>), <code class="doc-code">checkToolForBlock()</code> \u2192 {canMine, willDrop}, suggestions for replacement tools.',
                        '<b><code class="doc-code">chat.js</b></b> \u2014 canned category responses with cooldown interpolation ({user}/{health}/{task}); no LLM involved.']) }
                ]
            },
            {
                id: 'c6', num: 6, title: 'Memory & Reinforcement Learning',
                sections: [
                    { id: 's6-0', title: '6.0. Overview', html: p('Two memories: a semantic store of facts/places/lessons searched by meaning, and a numeric Q-table of which action pays off in which situation. Both persist under <code class="doc-code">memory_db/</code> and both are editable from the Knowledge Base UI (Chapter 13).') },
                    { id: 's6-1', title: '6.1. Vector Memory DB \u2014 memory.js', html: ul(['Storage: <code class="doc-code">vectra.LocalIndex</code> at <code class="doc-code">memory_db/index</code> + human-readable map <code class="doc-code">memory_db/memory_map.json</code> assigning short IDs like <code class="doc-code">MEM-12</code>.',
                        'Embeddings: provider <code class="doc-code">/embeddings</code> (text-embedding-3-small, or nomic-embed-text for ollama) with a local hashed fallback (<code class="doc-code">getLocalEmbedding()</code>: uni/bi-grams + char n-grams, L2-normalized).',
                        'API: <code class="doc-code">insertMemory</code> (dedupes at similarity \u22650.85), <code class="doc-code">searchRelevant(text, limit, {category,minScore})</code>, <code class="doc-code">deleteMemoryByShortId/updateMemoryByShortId</code>, <code class="doc-code">rememberLocation(name,pos)</code>, <code class="doc-code">rememberFact(fact,category)</code>.',
                        'Categories: <code class="doc-code">general</code> (default + all critic lessons), <code class="doc-code">location</code> (bases, "Starter Base"), <code class="doc-code">user_fact</code>.']) },
                    { id: 's6-2', title: '6.2. Q-Learning Engine \u2014 rlEngine.js', html: p('Tabular Q-learning saved to <code class="doc-code">memory_db/q_table.json</code> after every update (\u03b1=0.2, \u03b3=0.9, \u03b5=0.15 decaying \u00d70.995 to 0.03). States come from <code class="doc-code">discretizeState(bot)</code>: health|hunger|threat|daytime|wood|stone|foodSupply|toolTier (e.g. <code class="doc-code">high:full:none:day:enough:low:food:stone</code>). Actions: idle, eat, fight, flee, gather_wood, mine_stone, craft_gear \u2014 mapped to cortex names by <code class="doc-code">CORTEX_ACTION_MAP</code>. Rule-based priors (<code class="doc-code">getActionPreferences</code>) blend into \u03b5-greedy selection so the bot never learns obviously fatal habits from scratch.') },
                    { id: 's6-3', title: '6.3. Critic & Lessons \u2014 rlCritic.js', html: p('Before/after each action, <code class="doc-code">takeSnapshot()/computeDiff()</code> measure items gained/lost, health/food deltas and travel. Reward: +20 success / \u221212 failure, +3\u00d7health, +1.5\u00d7food, \u00b1items, distance bonus, \u22124 error, \u22126 idle-no-progress, \u2212100 death. The diff also asks the LLM for a \u2264150-char "Lesson:" (<code class="doc-code">queryLLMCritique</code>, heuristic fallback) stored via <code class="doc-code">memory.insertMemory</code> \u2014 so past mistakes literally resurface in future prompts. Rewards close the loop through <code class="doc-code">updateQValue</code> in the cortex tick.') }
                ]
            },
            {
                id: 'c7', num: 7, title: 'Task System',
                sections: [
                    { id: 's7-0', title: '7.0. Overview', html: p('Natural language becomes a tree of executable nodes. <code class="doc-code">src/tasks/</code> owns decomposition, sequential execution, benchmark worlds and crash-safe resume.') },
                    { id: 's7-1', title: '7.1. NL Decomposer \u2014 nlDecomposer.js', html: p('<code class="doc-code">decomposeNLNode(bot,node,executor)</code> sends DECOMPOSER_PROMPT (allowed leaf actions: goto/mine/craft/equip/place/build_house/chat) to the configured LLM with a strict json_schema reply, parses it (<code class="doc-code">extractJson</code> fallback) and appends child ACTION nodes <code class="doc-code">&lt;node.id&gt;_step_N</code>.') },
                    { id: 's7-2', title: '7.2. Task Tree Executor \u2014 taskTree.js', html: p('Nodes carry type NL|ACTION, label, data and status (pending/running/succeeded/failed). <code class="doc-code">TaskTreeExecutor.executeNode()</code> runs ACTION leaves through <code class="doc-code">bot.executeAction(data)</code>; NL nodes lazily decompose first, then run children sequentially. Roots are built in bot.js from parsed plan steps (<code class="doc-code">root_seq/root_single</code>).') },
                    { id: 's7-3', title: '7.3. Benchmark Tasks \u2014 taskManager.js', html: p('For evaluation runs (<code class="doc-code">MC_TASK</code>): types cooking/construction/techtree with 300 s timeouts. <code class="doc-code">initialize()</code> resets inventory, builds the scenario, teleports and distributes <code class="doc-code">initial_inventory</code>; completion checks count items (<code class="doc-code">checkItemPresence</code>, incl. two-agent "hells_kitchen" synced via <code class="doc-code">hells_kitchen_progress.json</code>) or validate voxel structures (<code class="doc-code">validateStructure</code>). The staging itself is <code class="doc-code">cookingTaskInitiator.js</code>: /fill flattening, mature wheat/carrot plots, summoned animals, and a pre-fueled stone-brick shack (door, crafting table, furnace with 64 coal, bed).') }
                ]
            },
            {
                id: 'c8', num: 8, title: 'Action System',
                sections: [
                    { id: 's8-0', title: '8.0. Overview & Registry', html: p('Everything the bot can physically do is an action handler merged by <code class="doc-code">actions/index.js \u2192 createExecutor(bot)</code>: each module registers handlers, they merge into one map, and <code class="doc-code">executeAction({action, ...})</code> dispatches with uniform <code class="doc-code">{success,error}</code> wrapping. <code class="doc-code">sequence</code> recurses through the same executor, and <code class="doc-code">coder.execute()</code> adds abort flags + watchdog safety around any run.') },
                    { id: 's8-1', title: '8.1. Basic Actions \u2014 basic.js', html: table(['Action', 'Does'], [
                        ['chat', 'Say text'],
                        ['goto', 'Walk to coords (pathfinder GoalNear)'],
                        ['attack', 'Start attack brain on entity'],
                        ['follow', 'Follow player on interval'],
                        ['stop', 'Clear goals/task'],
                        ['craft', 'Reach table + craft recipe'],
                        ['equip', 'Hold item'],
                        ['eat', 'Eat best/requested food'],
                        ['collect', 'Vacuum nearby drops (alias gather_wood; optional toss-to-player)'],
                        ['find_block', 'Advanced 3D spatial scan (spatialFinder.findBlocksAndClusters) grouping ores, logs, workstations, containers into veins/clusters with coords'],
                        ['sequence', 'Run nested step list']]) },
                    { id: 's8-2', title: '8.2. Building & Blueprints \u2014 building.js, builder.js, builder_utils.js', html: ul(['<b>Low level (building.js):</b> place (pre-placement foliage clearing, collision backing-up, floating site auto-scaffolding, auto-craft shortfall via <code class="doc-code">ensureBlocks</code>), build cuboid walls/floor/shell, fill box, wall along a Bresenham line, clear area top-down, template houses (basic/cottage/bunker). Interruptible via <code class="doc-code">bot.interrupt_code</code>.',
                        '<b>Blueprint engine (builder.js):</b> loads JSON templates from <code class="doc-code">library/builds/</code> (home, farm, animal_pen, storage_hut, cooking_shack, ironfarm, watch_tower) or <code class="doc-code">templates/</code> uploads; <code class="doc-code">getMaterialStatus</code> diffs required vs held; <code class="doc-code">gatherMaterialsForBlueprint</code> auto-gathers + crafts; staged construction foundation\u2192floor\u2192walls\u2192roof with special finishes (farm/ironfarm).',
                        '<b>Utilities (builder_utils.js):</b> facing rotation transforms, <code class="doc-code">validateStructure</code> scoring vs blueprint (% match), <code class="doc-code">repairStructure</code>, <code class="doc-code">captureWorldStructure</code> to scan real regions back into blueprint JSON. Actions: house_plan, build_house (remembers location), validate_build, repair_build, capture_blueprint.']) },
                    { id: 's8-3', title: '8.3. Mining & Complete Tree Felling \u2014 mining.js & spatialFinder.js', html: p('Actions: <code class="doc-code">mine</code> (locate vein, dig N), <code class="doc-code">strip_mine</code> (1\u00d72 tunnel + torch placement via <code class="doc-code">placeTorchForLight</code>), <code class="doc-code">chop_tree / gather_wood</code> (complete top-to-bottom whole-tree felling via <code class="doc-code">spatialFinder.fellWholeTreeSafely</code>).') +
                        ul(['<b>Full Tree Felling:</b> Scans 3D connected log structures (<code class="doc-code">findWholeTree3D</code>), sorts logs top-to-bottom, builds scaffolding if logs are out of reach, and completely clears the entire tree without leaving floating wood behind.',
                            '<b>Threat Safety:</b> Tree felling runs continuously under safe conditions, only pausing or aborting if live hostile threats are detected.']) },
                    { id: 's8-4', title: '8.4. Farming \u2014 farming.js', html: p('Actions: <code class="doc-code">create_farm</code> (till + plant plot; water lines every 9 blocks so one source hydrates its full 9\u00d79 band), plant (prioritizes hydrated farmland; supports "all" seed types), harvest (+replant; per-crop or "all"; maturity read from the <code class="doc-code">age</code> block state), <code class="doc-code">bonemeal</code> (accelerates growing crops), <code class="doc-code">farm_status</code> (mature/growing counts, empty farmland, hydration report), farm_cycle (harvest + replant + plant + eat/craft bread), auto_eat, craft_food (craft or smelt cooked foods).') +
                        ul(['<b>Crop mechanics:</b> wheat/carrots/potatoes mature at age 7 (~24\u201331 min on hydrated farmland), beetroot &amp; nether wart at age 3 (~10/~34 min); nether wart plants on soul sand.',
                            '<b>Hydration:</b> water within 4 blocks horizontally (same Y or one above) hydrates farmland and roughly doubles growth speed; dry farmland slows crops to hours.',
                            '<b>Instant chat commands:</b> farm / farm cycle, harvest [crop], plant [seeds], bonemeal [crop], create farm, farm status \u2014 handled by the brain without the LLM.']) },
                    { id: 's8-5', title: '8.5. Inventory & Chests \u2014 inventory.js', html: p('Actions: deposit, deposit_all (keep-list aware), inventory_cleanup (toss junk per <code class="doc-code">inventoryManager</code>), withdraw, inventory_list, sort_inventory \u2014 all operating on nearest chest containers.') },
                    { id: 's8-6', title: '8.6. Trading \u2014 trading.js', html: p('<code class="doc-code">show_trades</code> walks to a villager, opens the trade window, lists offers with profession parsing from metadata; <code class="doc-code">trade</code> verifies resources (<code class="doc-code">hasResources</code>) and executes the trade N times.') },
                    { id: 's8-7', title: '8.7. Hunting, Breeding & Fishing \u2014 hunting.js + fishing.js', html: table(['Action', 'Does'], [
                        ['<code class="doc-code">hunt {mob?, count?, cook?}</code>', 'Kills passive animals via <code class="doc-code">attackBrain.startAttack({allowPassive:true})</code>, collects drops per kill, optionally smelts; single-flight guard + coordinator owner <code class="doc-code">\u0027hunt\u0027</code>; bails on combat redirect/cancellation/low HP.'],
                        ['<code class="doc-code">breed {mob?, count(pairs)?}</code>', 'Feeds a same-species pair their breed food (wheat/carrot/seeds\u2026) with <code class="doc-code">activateEntity</code>, waits for the baby; shares the hunt lock family so breeding and hunting never overlap.'],
                        ['<code class="doc-code">hunt_status</code>', 'Reports health/food, meat inventory, nearby huntable species counts.'],
                        ['<code class="doc-code">fish {count?}</code>', 'Finds sky-open water, auto-crafts a rod if missing, casts/reels on randomized bite windows, collects drops; owner <code class="doc-code">\u0027fishing\u0027</code>.'],
                        ['<code class="doc-code">fish_status</code>', 'Fish inventory + water/rod availability report.']]) }
                ]
            },
            {
                id: 'c9', num: 9, title: 'Movement & Pathfinding',
                sections: [
                    { id: 's9-0', title: '9.0. Overview', html: p('Navigation combines <code class="doc-code">mineflayer-pathfinder</code>, runtime exclusion hooks in <code class="doc-code">src/utils/pathfinderHooks.js</code>, and a 3D terrain hazard scanning engine in <code class="doc-code">src/library/modules/caveFinder.js</code> that detects ravines, cliffs, deep holes, and cave entrances.') },
                    { id: 's9-1', title: '9.1. Cost Hooks & Hazard Exclusion', html: p('<code class="doc-code">applyHooks(bot)</code> patches <code class="doc-code">bot.pathfinder.setMovements</code> injecting five penalty exclusion areas:') +
                        ul(['<b>stallPenaltyHook</b> \u2014 growing penalty at recorded stuck positions (5-min expiry)',
                            '<b>mobHazardHook</b> \u2014 hostiles/creeper proximity penalties unless already fighting',
                            '<b>lavaFirePenaltyHook</b> \u2014 8000 for lava/fire/magma, 3500 for adjacent tiles',
                            '<b>deepHolePenaltyHook</b> \u2014 4500 penalty over drops of 3+ air blocks',
                            '<b>ravineCliffPenaltyHook</b> \u2014 3D chasm classifier (<code class="doc-code">caveFinder.classifyTerrainHazard</code>) returning up to 15000 penalty for lava pits, 9000+ for 8+ block ravines, and 5000+ for sheer cliffs']) },
                    { id: 's9-2', title: '9.2. Stall Detection & Doors', html: p('A 500 ms watchdog detects &lt;0.15 movement for &gt;2.5 s \u2192 <code class="doc-code">bot.recordStall(pos)</code> + forced goal recalculation. A 350 ms door sensor auto-opens closed doors/gates/trapdoors ahead while walking, and a <code class="doc-code">blockUpdate</code> listener recalculates paths when doors change state. Everything cleans up on <code class="doc-code">\u0027end\u0027</code>.') },
                    { id: 's9-3', title: '9.3. Movement Profiles', html: p('<code class="doc-code">configureMovements(bot,{canDig,dangerLevel,\u2026})</code> builds fresh Movements per mission: sprint/parkour toggles, swimming, and avoidance sets (chests, crafting tables, furnaces kept intact). Simple point navigation goes through <code class="doc-code">library/modules/searchNavigation.navigateToPosition()</code>.') },
                    { id: 's9-4', title: '9.4. Cave, Hole & Ravine Safe Pathfinder (caveFinder.js)', html: p('A dedicated 3D spatial scanner and safe navigation engine:') +
                        ul(['<b>Column Sampling & Classification (<code class="doc-code">scanVerticalColumn / classifyTerrainHazard</code>):</b> Downward raycasting calculates drop distances, floor materials, lava, and void gaps to classify hazards into safe, moderate, high, extreme, or fatal.',
                            '<b>Cave & Ravine Scanner (<code class="doc-code">scanCavesAndRavines</code>):</b> Scans 3D chunk volumes for ravines ($\ge 8$ block drops), underground cave entrances ($Y < 62$), and deep pits, returning a structured risk summary.',
                            '<b>Trajectory Safety Check (<code class="doc-code">isPathTrajectorySafe</code>):</b> Samples step-by-step points along a proposed line of movement to catch hidden cliffs or ravine chasms before stepping forward.',
                            '<b>Perimeter Detour Engine (<code class="doc-code">navigateSafelyAroundRavines</code>):</b> Computes perpendicular perimeter waypoints around ravine rims to bypass chasms safely.',
                            '<b>Gap Bridging Helper (<code class="doc-code">safeBridgeAcrossGap</code>):</b> Equips building blocks and crouches to place floor blocks across 1\u20132 block wide gaps or holes.']) }
                ]
            },
            {
                id: 'c10', num: 10, title: 'World Knowledge & Biomes',
                sections: [
                    { id: 's10-0', title: '10.0. Overview', html: p('The bot adapts strategy to where it stands. Each biome file in <code class="doc-code">src/biom/</code> is pure config consumed by the cortex, mining brain and world state; lookups translate that into concrete blocks, foods and hazards.') },
                    { id: 's10-1', title: '10.1. Biome Plan Schema', html: p('Every biome exports: keywords, logTypes/nativeWood, plankTypes, shelterBlocks, canSleepInBed, foodSources, stoneEquivalents, hazards, resourceTargets{immediate/tools/food/safety}, relocation rules, survivalPriorities[{action,target,urgency,reason}] and survivalSteps/tip. Dispatcher <code class="doc-code">index.js</code> exposes getters used everywhere: <code class="doc-code">getCurrentBiomePlan, getRiskFlags (avoidBeds/avoidLava/avoidVoid/needsGoldArmor\u2026), getSurvivalPriorities, getEmergencyFoodTargets, canSleepInBed, getRelocationPlan</code>.') },
                    { id: 's10-2', title: '10.2. Per-Biome Plans', html: ul(['<b>forest.js</b> \u2014 default fallback; oak/birch/jungle logs; standard progression.',
                        '<b>cave.js</b> \u2014 nativeWood:false; torches urgency 100; relocate to surface; avoid deep_dark/Warden.',
                        '<b>desert.js</b> \u2014 acacia/oak, sandstone shelter (sand falls!), relocate if no logs/water.',
                        '<b>cold.js</b> \u2014 spruce; avoid powder snow (urgency 100); salmon/berries diet.',
                        '<b>nether.js</b> \u2014 crimson/warped stems, non-flammable shelter, gold armor vs piglins, beds explode \u2192 canSleepInBed:false.',
                        '<b>end.js</b> \u2014 no wood, chorus fruit, void/enderman/dragon hazards, beds explode.',
                        '<b>ocean.js</b> \u2014 shore-first targets (air/boat/kelp), cooked fish, drowning/guardian risks.']) },
                    { id: 's10-3', title: '10.3. World State Snapshot \u2014 worldState.js', html: p('<code class="doc-code">getWorldState(bot)</code> renders the === WORLD STATE === text block fed to the LLM: position, health/food, held item, armor, day-time + timeOfDay, biome evidence (name/source/confidence %/temperature), first 20 inventory stacks, entities within 30 m (max 15), notable blocks nearby (chests, tables, furnaces, ores, crops, logs within 32 m, top 5 each with coords), and the current task string.') },
                    { id: 's10-4', title: '10.4. Game Data Lookups', html: p('<code class="doc-code">library/data.js</code> answers "what drops X", "who drops Y", "recipe for Z" from <code class="doc-code">modules/irems/{blockDropMap,mobMap,craft}.json</code>, preferring the live registry. <code class="doc-code">itemNameResolver.resolveItemName()</code> maps fuzzy names (wood\u2192oak_log, steak\u2192cooked_beef) via aliases \u2192 registry exact \u2192 fuzzy word-overlap \u226570%. Geometry helpers live in <code class="doc-code">calc.js</code> (distance2D/3D, yaw/pitch aiming).') },
                    { id: 's10-5', title: '10.5. Block Knowledge Base \u2014 blockKnowledge.js', html: p('Curated wiki data (<code class="doc-code">modules/irems/blockKnowledge.json</code>: hardness, blast resistance, required tool + minimum tier, drops + counts, gravity/flammable/light flags, Y-level hints, Silk-Touch rules) merged in four layers \u2014 curated \u2192 derived (<code class="doc-code">deepslate_*</code> clones its base ore at +1.5 hardness) \u2192 family rules (<code class="doc-code">_planks/_wool/_concrete/terracotta/glass/stairs/_leaves\u2026</code> patterns) \u2192 live <code class="doc-code">bot.registry</code> enrichment for anything unlisted.') +
                        ul(['<b>LLM surface:</b> actions <code class="doc-code">block_info {block}</code>, <code class="doc-code">tool_for {block}</code> (requirement + best owned tool + estimated seconds per block), <code class="doc-code">blocks_nearby {category, radius}</code>; SYSTEM_PROMPT carries the ore-tier cheat-sheet and tells the LLM to query before mining unfamiliar blocks.',
                            '<b>Instant chat:</b> <code class="doc-code">block info iron_ore</code>, <code class="doc-code">what tool do I need for obsidian</code>, <code class="doc-code">how long to mine diamond_ore</code>.',
                            '<b>Mining brain integration:</b> miningRules requirement lookups fall back to this KB when neither the live registry nor its static table knows a block.',
                            '<b>Break-time math</b> follows the wiki formula: matching tool type applies its speed multiplier (wood 2 / stone 4 / iron 6 / diamond 8 / netherite 9 / gold 12); failing the harvest tier adds the \u00d75 penalty; hand = speed 1.']) }
                ]
            },
            {
                id: 'c11', num: 11, title: 'Cooking & Food',
                sections: [
                    { id: 's11-0', title: '11.0. Overview', html: p('<code class="doc-code">src/cook/index.js</code> automates everything furnace-shaped: finding, placing, fueling, smelting and cleaning up \u2014 exposed as the <code class="doc-code">cookBestFood</code>/<code class="doc-code">smeltBestOre</code> skills the brain and LLM can call.') },
                    { id: 's11-1', title: '11.1. Furnace Controller Flow', html: ol(['<code class="doc-code">findNearbyCookingBlock()</code> \u2014 smoker \u2192 blast furnace \u2192 furnace within 16 blocks.',
                        '<code class="doc-code">ensureFurnacePlaced()</code> \u2014 none found? auto-craft a furnace, then try upgrading to a <b>smoker</b> (furnace+4 logs at a nearby table, 2\u00d7 food speed) before placing; remembers it as <code class="doc-code">_temporaryCookingFurnace</code> for pickup.',
                        '<code class="doc-code">ensureFuel(count)</code> \u2014 ranked by items smelted per unit: lava bucket (100) \u226b coal block (80) \u226b blaze rod / dried kelp block (12) \u226b coal/charcoal (8) \u226b planks (1.5) \u226b stick (0.5); picks the smallest unit that covers the job to avoid wasting lava buckets, crafts planks from logs if empty-handed.',
                        '<code class="doc-code">smeltItem(input,count)</code> \u2014 open furnace UI, load input + fuel units computed from the chosen fuel\u0027s smelts-per-item, poll output slot (10 s/item cap), collect results, retrieve temp station.',
                        '<code class="doc-code">cookBestFood()/smeltBestOre()</code> \u2014 prefer items matching active taskManager targets, else best candidate from <code class="doc-code">library/cook/{cookable_foods,ore_smelting}.json</code>; <code class="doc-code">cookingReport()</code> summarizes in chat.']) }
                ]
            },
            {
                id: 'c12', num: 12, title: 'LLM Skills Library',
                sections: [
                    { id: 's12-0', title: '12.0. Overview', html: p('Beyond whole-action planning, the LLM can call granular tools. <code class="doc-code">library/functions.js</code> maps skill names to implementations (<code class="doc-code">SKILL_HANDLERS</code>, dispatched via <code class="doc-code">executeSkill(bot,name,params)</code>), and <code class="doc-code">library/skills.js</code> holds the high-level routines those handlers delegate to.') },
                    { id: 's12-1', title: '12.1. Available Skills', html: table(['Skill', 'Backed by'], [
                        ['gatherLogs', 'actions/mining gather logic'],
                        ['mineBlock', 'blockCollection.findAndCollectBlock'],
                        ['craftItem / makeItem', 'brain/craft'],
                        ['eatFood', 'brain/eat'],
                        ['huntDrop', 'eat-brain hunting'],
                        ['getRecipe / getCraftTree', 'data + craft.resolveDependencies'],
                        ['getBlockDrop / getMobInfo', 'library/data lookups'],
                        ['getBuild / listKnownBuilds', 'blueprints'],
                        ['getCookableFood / getSmeltableOre', 'library/cook data'],
                        ['cookBestFood / smeltBestOre', 'cook controller']]) +
                        p('Providers: <code class="doc-code">src/providers/index.js</code> normalizes 15+ backends (openrouter, openai, ollama, lmstudio, groq, anthropic, deepseek, together, localai, vllm, mistral, gemini, xai, perplexity, custom) onto one REST surface, with <code class="doc-code">testConnection()</code> trying OpenAI ping \u2192 Anthropic messages \u2192 Ollama generate \u2192 GET /models in order.') }
                ]
            },
            {
                id: 'c13', num: 13, title: 'Dashboard & API Server',
                sections: [
                    { id: 's13-0', title: '13.0. Overview & Security', html: p('<code class="doc-code">src/dashboard/server.js</code> serves <code class="doc-code">public/</code> on port 3000 (binds <code class="doc-code">127.0.0.1</code> by default \u2014 <code class="doc-code">DASHBOARD_HOST</code>/<code class="doc-code">DASHBOARD_PORT</code>), mirrors console output over Socket.IO (<code class="doc-code">log</code> events, buffer 100), throttles bot telemetry into <code class="doc-code">state</code>, and accepts controls (<code class="doc-code">start-bot</code>, <code class="doc-code">save-settings</code>, <code class="doc-code">command</code>, <code class="doc-code">stop</code>).') +
                        p('<b>Control-plane auth:</b> a random per-boot token (<code class="doc-code">DASHBOARD_TOKEN</code> to pin) is served same-origin via <code class="doc-code">GET /api/config</code>; every Socket.IO handshake must present it (<code class="doc-code">io.use</code>) or is rejected. The UI fetches the token before connecting (with localhost fallbacks for the Tauri shell). The API key is never broadcast \u2014 status payloads carry a masked form only, and masked values echoed back from Settings are ignored when saving.') +
                        p('The UI tabs: Dashboard (stats/status), <b>Multi Bot</b> (agent manager, Ch 18), Terminal (log + commands), Preview (3D preview stream), Inventory (texture-atlas grids), <b>Crafting & Builds</b> (searchable quick crafting panel with 50+ recipes), Upload (structure templates), Knowledge (this reader), <b>Provider</b> (per-bot LLM endpoint & provider configuration with Alt+D bot switcher), <b>Persona</b> (per-bot AI persona generator, system prompt & presets with Alt+D bot switcher), and Server Settings (Minecraft host & connection details).') },
                    { id: 's13-1', title: '13.1. HTTP API', html: table(['Route', 'Purpose'], [
                        ['GET /api/config', 'Same-origin auth token for the socket handshake'],
                        ['GET /api/settings-spec', 'Declarative settings spec (validation source of truth)'],
                        ['GET /api/usage', 'Session LLM token accounting per slot'],
                        ['GET /api/profiles', 'List persona/tuning presets from profiles/'],
                        ['POST /api/profiles/apply', 'Merge a preset into .env + live config'],
                        ['GET /api/agents', 'List hub-managed agents and their state'],
                        ['GET /api/knowledge', 'List memories (memory_map.json + vectra data.json)'],
                        ['POST /api/knowledge', 'Insert memory via memoryBank.insertMemory'],
                        ['DELETE /api/knowledge/:shortId', 'Delete MEM-id from both stores'],
                        ['GET /api/textures[...]', 'Atlas metadata (blocks/items/food)'],
                        ['GET /api/structures', 'List uploaded blueprints'],
                        ['POST /api/upload-structure', 'Save blueprint JSON to templates/'],
                        ['GET /api/rl/status', 'Autonomy mode, epsilon, rewards'],
                        ['POST /api/rl/config', 'Set llm|rl mode / epsilon'],
                        ['POST /api/provider/test', 'Probe provider connectivity (masked keys are substituted server-side)'],
                        ['POST /api/persona/process', 'Generate/improve persona via LLM']]) +
                        p('Socket extras: <code class="doc-code">start-agent / stop-agent / restart-agent / send-to-agent</code> control the hub (Ch 18); outgoing <code class="doc-code">agents-list</code> events mirror agent state. <code class="doc-code">save-settings</code> payloads are validated against <code class="doc-code">public/settings_spec.json</code> first \u2014 unknown keys are dropped, types coerced, ranges enforced (Ch 20).') },
                    { id: 's13-2', title: '13.2. Knowledge Base Window', html: p('The Knowledge tab opens either embedded or a standalone Tauri window (Chapter 14) rendering this very reader: dark mdBook-style UI with sidebar TOC, resizable splitter, S / Alt+S shortcuts. Its data comes straight from <code class="doc-code">memory_db/</code> \u2014 delete a card there and the bot truly forgets it.') }
                ]
            },
            {
                id: 'c14', num: 14, title: 'Desktop Shell (Tauri)',
                sections: [
                    { id: 's14-0', title: '14.0. Overview', html: p('<code class="doc-code">src-tauri/src/lib.rs</code> provides the frameless window experience. The main window loads <code class="doc-code">http://localhost:3000</code> (819\u00d7614, decorations off, bg #060608) with a custom HTML titlebar driving Rust commands.') },
                    { id: 's14-1', title: '14.1. Window Commands', html: ul(['<code class="doc-code">minimize_window / maximize_window / close_window / is_window_maximized</code> \u2014 titlebar buttons; Resized emits <code class="doc-code">window:maximized</code> so the icon flips to Restore.',
                        '<code class="doc-code">zoom_in/out/reset</code> \u2014 clamped 0.3\u20133.0 zoom via managed state.',
                        '<code class="doc-code">reload</code>, <code class="doc-code">get_stored_state/set_stored_state</code> (persisted to app-data JSON), <code class="doc-code">open_folder_dialog</code>, <code class="doc-code">show_alert</code>.']) },
                    { id: 's14-2', title: '14.2. Knowledge Window & Context Menu', html: p('<code class="doc-code">open_knowledge_window</code> creates/focuses a second frameless window (860\u00d7620, min 560\u00d7400) loading <code class="doc-code">knowledge.html</code> \u2014 the standalone reader. <code class="doc-code">show_context_menu(x,y)</code> pops Copy/Paste/Minimize/Maximize/Close (+Inspect in debug), with paste injected through an eval bridge installed on every page load.') },
                    { id: 's14-3', title: '14.3. Process Management', html: p('In production builds the shell spawns bundled/system Node running <code class="doc-code">src/bot.js</code> head-less (Windows CREATE_NO_WINDOW, logs to app log dir) and kills the tree via <code class="doc-code">taskkill /f /t</code> when the main window closes \u2014 one app icon, zero stray consoles.') }
                ]
            },
            {
                id: 'c15', num: 15, title: 'In-Game Command Reference & Examples',
                sections: [
                    { id: 's15-0', title: '15.0. Overview', html: p('Players in the Minecraft world can command the bot directly through in-game chat. Chat is gated to the owner specified by <code class="doc-code">OWNER_USERNAME</code>. Commands prefixed with <code class="doc-code">!</code> execute instant system actions; natural language messages are processed by the LLM Brain and rule-based survival engine.') },
                    { id: 's15-1', title: '15.1. System & Admin Commands (!)', html: table(['Command', 'Description / Example'], [
                        ['<code class="doc-code">!help</code>', 'Displays a quick list of available commands and bot status in chat.'],
                        ['<code class="doc-code">!stop</code>', 'Instantly halts current tasks, pathfinding, and autonomous actions.'],
                        ['<code class="doc-code">!status</code>', 'Prints current health, food, position, active task, and threat level.'],
                        ['<code class="doc-code">!commands</code>', 'Shows category shortcuts for mining, building, crafting, and combat.'],
                        ['<code class="doc-code">!reset</code>', 'Resets temporary pathfinding state, task tree, and clears stuck locks.'],
                        ['<code class="doc-code">!autonomy on|off|status</code>', 'Toggles or checks AI autonomous survival mode.'],
                        ['<code class="doc-code">!rl status|llm|rl</code>', 'Switches autonomy engine between Reinforcement Learning and LLM mode.'],
                        ['<code class="doc-code">!persona [text]</code>', 'Displays or updates the bot personality prompt dynamically in real time.'],
                        ['<code class="doc-code">!look</code> / <code class="doc-code">!what do you see</code>', 'Captures what the bot sees (pixel screenshot when the vision stack is installed, otherwise a rich sensor description) and answers in chat; stored for follow-up questions (Ch 19).'],
                        ['<code class="doc-code">!look at &lt;name&gt;</code>', 'Same, focusing attention on the nearest entity matching the name.'],
                        ['<code class="doc-code">!code &lt;goal&gt;</code>', 'Has the LLM write and run its own JavaScript against the action/skill API to accomplish the goal (sandboxed; requires <code class="doc-code">ALLOW_INSECURE_CODING=true</code>, Ch 17).']]) },
                    { id: 's15-2', title: '15.2. Mining, Harvesting & Gathering', html: table(['In-Game Command Example', 'Action & Tool Ranking Behavior'], [
                        ['<code class="doc-code">mine 10 iron_ore</code>', 'Searches for nearby iron ore veins and mines 10 blocks, auto-equipping highest tier pickaxe (Iron/Stone).'],
                        ['<code class="doc-code">chop tree</code>', 'Finds nearest tree and fells the entire trunk top-to-bottom using the best available Axe (Netherite > Diamond > Iron > Stone > Wood).'],
                        ['<code class="doc-code">gather 8 oak_log</code>', 'Chops surrounding trees until 8 oak logs are collected in inventory.'],
                        ['<code class="doc-code">strip mine 20 south</code>', 'Digs a 1x2 tunnel 20 blocks south, placing torches every 6 blocks and auto-mining revealed ores.'],
                        ['<code class="doc-code">find block iron_ore</code>', 'Scans a 48-block 3D radius and reports ore cluster counts and nearest distance.'],
                        ['<code class="doc-code">harvest</code>', 'Harvests ALL mature crops nearby (wheat/carrots/potatoes/beetroots/nether wart) and replants from reserved seeds.'],
                        ['<code class="doc-code">plant carrots</code>', 'Plants the given seed (or all owned seeds) on empty farmland \u2014 hydrated farmland first since it grows ~2\u00d7 faster.'],
                        ['<code class="doc-code">bonemeal wheat</code>', 'Crafts bone meal from bones if needed, then applies it to growing crops to skip growth stages.'],
                        ['<code class="doc-code">create farm</code>', 'Tills a 9\u00d79 plot at the bot\u2019s feet, digs centered water channels (one source hydrates its full 9\u00d79 band), plants if seeds available; auto-crafts a hoe first if none usable.'],
                        ['<code class="doc-code">block info diamond_ore</code>', 'Knowledge-base lookup: hardness, required tool + tier, drops, break time, special notes (lava risk at Y -59 etc.).'],
                        ['<code class="doc-code">what tool for obsidian</code>', 'Answers requirement (diamond pickaxe), best owned tool, and estimated seconds per block \u2014 warns when harvesting is impossible.']]) },
                    { id: 's15-3', title: '15.3. Movement & Navigation', html: table(['In-Game Command Example', 'Navigation Engine Behavior'], [
                        ['<code class="doc-code">follow me</code>', 'Follows the commanding player continuously, maintaining a safe 2.5m distance.'],
                        ['<code class="doc-code">come here</code>', 'Navigates directly to the player\'s current coordinates.'],
                        ['<code class="doc-code">goto 120 64 -300</code>', 'Pathfinds to specific coordinates (X=120, Y=64, Z=-300) with cliff/ravine detour safety.'],
                        ['<code class="doc-code">stop</code>', 'Clears follow goals, pathfinder target, and halts movement.']]) },
                    { id: 's15-4', title: '15.4. Crafting, Smelting & Inventory', html: table(['In-Game Command Example', 'Crafting & Smelting Engine Behavior'], [
                        ['<code class="doc-code">craft 4 torch</code>', 'Auto-resolves dependency chain (log -> planks -> sticks + coal/charcoal) and crafts 4 torches.'],
                        ['<code class="doc-code">craft iron_pickaxe</code>', 'Crafts an iron pickaxe using iron ingots and sticks, placing temporary crafting table if needed.'],
                        ['<code class="doc-code">craft shield</code>', 'Crafts a shield and automatically equips it in the off-hand for combat protection.'],
                        ['<code class="doc-code">cook food</code>', 'Places a furnace, loads fuel, and cooks raw beef/pork/mutton into cooked meat.'],
                        ['<code class="doc-code">collect drops</code>', 'Scans nearby area for dropped item stacks and walks over to pick them up.'],
                        ['<code class="doc-code">clean inventory</code>', 'Tosses low-value excess items (dirt, netherrack, extra seeds) to free up slots.']]) },
                    { id: 's15-5', title: '15.5. Combat & Defense', html: table(['In-Game Command Example', 'Combat & Retaliation Behavior'], [
                        ['<code class="doc-code">attack creeper</code>', 'Engages with per-mob tactics: strike once then back out of the 1.5 s fuse; if cornered at \u22644.5 blocks it faces the creeper and shields the blast.'],
                        ['<code class="doc-code">equip sword</code>', 'Ranks weapons by damage/speed/durability and equips strongest.'],
                        ['<code class="doc-code">gear up</code>', 'Crafts and equips full available armor set and shield; the durability manager keeps swapping worn pieces for healthier spares mid-fight (warns below 20%, swaps below 10%).'],
                        ['<code class="doc-code">combat status</code>', 'Reports health/food plus loadout: weapon, shield durability %, per-slot armor ranks.'],
                        ['(automatic)', 'Smart shield timing \u2014 raised only when a projectile is actually in flight or a blast is imminent (blocking slows movement and prevents swinging); never turtles vs axe wielders (vindicators/piglin brutes/axe players disable shields 5 s).']]) },
                    { id: 's15-5b', title: '15.5b. Hunting, Breeding, Fishing & Home', html: table(['In-Game Command Example', 'Survival Engine Behavior'], [
                        ['<code class="doc-code">hunt</code> / <code class="doc-code">hunt 3 cows</code>', 'Kills the nearest passive animal(s) through the combat engine, collects drops, optionally smelts; species aliases work ("hunt beef" \u2192 cows).'],
                        ['<code class="doc-code">breed</code> / <code class="doc-code">breed sheep</code>', 'Feeds two animals their breed food until a baby spawns; autonomous hunts breed instead of kill when a species drops to \u22646 nearby.'],
                        ['<code class="doc-code">fish</code>', 'Walks to open water, auto-crafts a fishing rod from sticks+string if needed, fishes ~3 catches.'],
                        ['<code class="doc-code">farm status</code> / <code class="doc-code">hunt status</code>', 'Field report: mature/growing crops, hydration, empty farmland / meat stock + nearby animals.'],
                        ['<code class="doc-code">go home</code> / <code class="doc-code">bed</code>', 'Walks back to the remembered bed/spawn point (also automatic after death).'],
                        ['<code class="doc-code">set home</code>', 'Marks current position as home in long-term memory (survives restarts).'],
                        ['<code class="doc-code">where is my bed</code>', 'Prints stored bed/home coordinates.']]) },
                    { id: 's15-6', title: '15.6. Building & Area Manipulation', html: table(['In-Game Command Example', 'Builder & Structural Engine Behavior'], [
                        ['<code class="doc-code">build house</code>', 'Gathers required materials and constructs the <code class="doc-code">home</code> blueprint starter base.'],
                        ['<code class="doc-code">build cooking_shack</code>', 'Constructs a dedicated shelter with built-in furnace, smoker, and storage chest.'],
                        ['<code class="doc-code">wall oak_planks 100 64 100 110 64 100 3</code>', 'Builds a 3-block high wall of oak planks between the two coordinate endpoints.'],
                        ['<code class="doc-code">clear 100 64 100 110 70 110</code>', 'Clears all blocks inside the specified 3D cuboid area top-down.']]) },
                    { id: 's15-7', title: '15.7. Natural Language AI Prompts', html: p('The bot\'s LLM Brain processes complex multi-step instructions into sequential task trees:') +
                        ul(['<code class="doc-code">"Gather materials for a starter base and build it near me"</code> \u2014 Decomposes into gathering logs, crafting planks, checking blueprint readiness, and executing construction.',
                            '<code class="doc-code">"Mine 12 iron ore, smelt it into ingots, and craft an iron pickaxe and shield"</code> \u2014 Sequences mining, furnace setup, smelting, and gear crafting.',
                            '<code class="doc-code">"Explore the nearby forest, collect food, and build a safe shelter before nightfall"</code> \u2014 Combines food procurement, wood felling, and biome shelter construction under LLM brain supervision.']) }
                ]
            },
            {
                id: 'c16', num: 16, title: 'Prompting Pipeline & Action Docs',
                sections: [
                    { id: 's16-0', title: '16.0. Overview', html: p('Chapter 3 described <b>when</b> the LLM is called; this chapter covers <b>what</b> goes into the prompt and how replies are made safe to execute: a single-source-of-truth action registry with embedding retrieval, grammar validation with self-repair, summarizing history compaction, and per-slot model/usage plumbing.') },
                    { id: 's16-1', title: '16.1. Action Registry & Doc Retrieval', html: p('<code class="doc-code">src/llm/actionDocs.js</code> declares every action once \u2014 group, summary, typed parameters, defaults \u2014 and generates all LLM-facing docs from that spec, so documentation can never drift from code.') +
                        ul(['<b>Retrieval:</b> each doc is embedded locally (hash-based hybrid embedder shared with memory, zero API cost); per turn the request is embedded too and actions ranked by cosine similarity + keyword overlap. A core set (chat/goto/stop/craft/sequence/mine/chop_tree/gather_wood/build_house/hunt/auto_eat/inventory_list) is always shown plus the top matches.',
                            '<b>Tuning:</b> <code class="doc-code">RELEVANT_ACTIONS_COUNT</code> (default 10; -1 = full catalog). Prompts stay small as actions multiply.',
                            '<b>Safety net:</b> the dispatcher auto-corrects unknown action names at execution time too.']) },
                    { id: 's16-2', title: '16.2. Grammar Validation & Self-Repair', html: p('Before any plan executes, <code class="doc-code">validatePlan()</code> checks it against both registries:') +
                        ul(['Unknown actions get Levenshtein suggestions ("sqence" \u2192 did you mean "sequence"?).',
                            'Item/block/crop names are normalized then verified against <code class="doc-code">itemsByName/blocksByName</code> with singular/plural repair and bounded fuzzy matching (dimond_ore \u2192 diamond_ore). Generic values like crop "all" are whitelisted.',
                            'Counts clamped (1\u201364), coordinates forced finite, enum fields coerced.',
                            'Model-judgment issues trigger one automatic repair round trip (flawed plan + correction message back to the LLM); mechanical fixes apply silently.']) },
                    { id: 's16-3', title: '16.3. Summarizing History Compaction', html: p('Instead of dropping old turns at the 20-entry cap, the overflow chunk is compressed by the chat model into terse notes (\u226480 words; extractive fallback if the call fails). Notes join a rolling summary injected every turn under [CONVERSATION MEMORY SO FAR]; raw turns append to <code class="doc-code">memory_db/histories/&lt;date&gt;.jsonl</code>. Together with vectra RAG this gives conversational continuity <i>and</i> long-term factual recall.') },
                    { id: 's16-4', title: '16.4. Structured Output Fallback & Stale Guard', html: p('<code class="doc-code">callChatCompletion()</code> sends strict json_schema response format first; providers that reject structured output are detected from the error text and transparently retried without it.') +
                        p('The stale-generation guard bumps a sequence counter per incoming owner message; if it moved while generating, the outdated reply is discarded silently. A repeat-loop guard separately blocks identical plans re-fired 4\u00d7 within 30 s (<code class="doc-code">repeat_loop_detected</code>).') },
                    { id: 's16-5', title: '16.5. Model Slots, Usage & Prompt Logging', html: table(['Setting', 'Purpose'], [
                        ['<code class="doc-code">LLM_AUTONOMY_MODEL</code>', 'Cheaper model for background autonomy ticks'],
                        ['<code class="doc-code">LLM_EMBEDDING_MODEL</code>', 'Embedding model for memory retrieval'],
                        ['<code class="doc-code">VISION_MODEL</code>', 'Multimodal model for !look analysis (Ch 19)'],
                        ['<code class="doc-code">LOG_ALL_PROMPTS=true</code>', 'Log full request/response pairs to logs/prompts/']]) +
                        p('Every completion records token usage keyed by slot (chat/autonomy/summary/coding/vision), exposed at GET /api/usage and live on the Settings tab.') }
                ]
            },
            {
                id: 'c17', num: 17, title: 'Model-Written Code (!code)',
                sections: [
                    { id: 's17-0', title: '17.0. Overview', html: p('<code class="doc-code">!code &lt;goal&gt;</code> lets the LLM solve goals the parameterized actions cannot cover ("build a spiral staircase over the ravine") by writing its own JavaScript against the bot API. Modeled on Mindcraft\u2019s !newAction; gated behind <code class="doc-code">ALLOW_INSECURE_CODING=true</code>.') },
                    { id: 's17-1', title: '17.1. The Pipeline', html: ol(['<b>Prompt:</b> coding instructions + generated API docs (skill/world signatures extracted from live sources), helpers (log/sleep/actions.execute/Vec3) and previous-attempt feedback.',
                        '<b>Transform:</b> strip fences, rewrite console.log \u2192 log, inject <code class="doc-code">if (bot._newActionStop) return;</code> after each statement so !stop works mid-loop.',
                        '<b>Lint:</b> banned constructs (require/import/process/fs/fetch/WebSocket/timers/eval/Function/__proto__\u2026) and unknown skills.*/world.*/actions.* references reject the code before it runs.',
                        '<b>Execute:</b> wrapped in an async IIFE inside a Node vm context exposing ONLY bot, actions, skills, world, Vec3, log, sleep (+ inert Math/Date/JSON). Wall-clock timeout (<code class="doc-code">CODE_TIMEOUT_MINS</code>) and stop polling run alongside.',
                        '<b>Feedback:</b> lint or runtime errors append to the next attempt\u2019s prompt; up to NEW_ACTION_MAX_ATTEMPTS (default 5).']) },
                    { id: 's17-2', title: '17.2. Safety Model & Limits', html: p('The sandbox is a convenience boundary, not a hard security wall \u2014 like Mindcraft, the real containment for hostile code is running the whole app in a container. The bot reference passed in is real (that is what makes the API useful), so enable this only with providers you trust. Results and logs are written into conversation history so follow-up turns know what happened.') +
                        ul(['Verified behaviors: statement interrupts halt infinite loops within ~1 tick; runtime errors surface with messages; banned constructs never reach execution.',
                            'Observability: every generated script runs under the standard coder.execute guard, so cortex preemption still applies.']) }
                ]
            },
            {
                id: 'c18', num: 18, title: 'Multi-Agent System',
                sections: [
                    { id: 's18-0', title: '18.0. Overview', html: p('The dashboard doubles as a hub (Mindserver-style): extra named bots run as separate child processes of <code class="doc-code">src/bot.js</code>, register themselves over an authenticated Socket.IO namespace, and can exchange chat messages relayed through the hub without touching Minecraft chat. Manage everything from the sidebar\u2019s dedicated <b>Multi Bot</b> tab (spawn form, live agent cards with status/uptime, per-agent messaging), or via socket events <code class="doc-code">start-agent / stop-agent / restart-agent</code>.') },
                    { id: 's18-1', title: '18.1. Hub & Child Architecture', html: ul(['<b>Manager (<code class="doc-code">src/hub/manager.js</code>, main process):</b> validates names (3\u201316 chars), forks <code class="doc-code">src/bot.js</code> with <code class="doc-code">AGENT_NAME + AGENT_ID + MC_AUTO_START=true + JOIN_HUB=true + DASHBOARD_TOKEN</code>, pipes child logs with a [name] prefix, tracks liveness, broadcasts <code class="doc-code">agents-list</code>.',
                        '<b>Client (<code class="doc-code">src/hub/client.js</code>, child process):</b> on bot spawn connects to <code class="doc-code">&lt;hub&gt;/hub</code> namespace with the token, receives <code class="doc-code">relay-message</code> events, answers <code class="doc-code">agent-command shutdown</code>, and pushes a status heartbeat.',
                        '<b>Relay:</b> <code class="doc-code">send-to-agent {to, message}</code> from any UI client (or another agent) is forwarded to the target and injected into its normal command pipeline labeled <code class="doc-code">[bot&lt;from&gt;]</code> \u2014 bypassing the owner gate but fully visible in history.'
                    ]) },
                    { id: 's18-2', title: '18.2. Per-Agent Isolation', html: table(['State', 'Primary bot', 'Named agent'], [
                        ['Vector memory', '<code class="doc-code">memory_db/</code>', '<code class="doc-code">memory_db/&lt;name&gt;/</code>'],
                        ['Q-table', '<code class="doc-code">memory_db/q_table.json</code>', '<code class="doc-code">memory_db/&lt;name&gt;/q_table.json</code>'],
                        ['Crash snapshot', '<code class="doc-code">recovery_snapshot.json</code>', '<code class="doc-code">recovery_snapshot_&lt;name&gt;.json</code>'],
                        ['Coop progress', '<code class="doc-code">hells_kitchen_progress.json</code>', '<code class="doc-code">..._&lt;name&gt;.json</code>'],
                        ['Identity', '.env MC_USERNAME', '<code class="doc-code">MC_USERNAME=&lt;name&gt;</code>']]) +
                        p('<code class="doc-code">AGENT_ID</code> also fixes cooperative benchmarks: task assignment, per-agent inventories and the hells-kitchen handshake now use the env discriminator instead of the never-assigned count_id vestige. The dashboard itself never starts its HTTP server in JOIN_HUB mode, so children cannot collide on port 3000.') }
                ]
            },
            {
                id: 'c19', num: 19, title: 'Vision (!look)',
                sections: [
                    { id: 's19-0', title: '19.0. Overview', html: p('<code class="doc-code">!look</code>, <code class="doc-code">!look at &lt;name&gt;</code> and <code class="doc-code">!what do you see</code> give the bot eyes. Two strategies with automatic fallback:') +
                        ul(['<b>Pixel capture:</b> a headless first-person renderer (three.js + node-canvas-webgl + prismarine-viewer chunk meshing) draws the world from the bot\u2019s position/yaw/pitch to a JPEG; a multimodal model (<code class="doc-code">VISION_MODEL</code>) describes it. Requires the optional native stack plus C++ build tools for <code class="doc-code">gl</code>.',
                            '<b>Sensor description:</b> always available \u2014 facing direction, time/biome/light, blocks ahead and underfoot, entities within 32 m sorted by distance with health, optional focus target \u2014 summarized by the chat model into one sentence.']) +
                        p('Either way the observation lands in conversation history tagged [Visual observation] / [Scene observation], so follow-ups like "how many zombies did you mention?" work naturally. Screenshots are kept under <code class="doc-code">logs/screenshots/</code>; tuning via VISION_WIDTH/HEIGHT/VIEW_DISTANCE.') }
                ]
            },
            {
                id: 'c20', num: 20, title: 'Configuration, Profiles & Evaluation',
                sections: [
                    { id: 's20-0', title: '20.0. Settings Spec Validation', html: p('<code class="doc-code">public/settings_spec.json</code> declares every editable setting (key, group, type, defaults, ranges, patterns). <code class="doc-code">src/config/settingsSpec.js</code> coerces and validates each dashboard save before it reaches .env: unknown keys are dropped, numbers range-checked, enums enforced, booleans normalized, username patterns applied. The spec is served at GET /api/settings-spec so future UI forms can be generated from it.') },
                    { id: 's20-1', title: '20.1. Profile Presets', html: p('JSON presets in <code class="doc-code">profiles/</code> bundle a persona with autonomy tuning. Ships survival (balanced self-improvement), builder (construction-focused, wider doc retrieval) and assistant (reactive, quiet). Apply from Persona tab \u2192 Profile Preset or POST /api/profiles/apply {name}: persona and env overrides merge into .env and the live config; identity/connection keys are never touched. Both Provider and Persona tabs support per-bot configuration for multi-agent setups with Alt+D quick bot switching.') },
                    { id: 's20-2', title: '20.2. Evaluation Harness', html: p('Benchmark tasks run head-less end-to-end:') +
                        ol(['Task files (see <code class="doc-code">evals/example_tasks.json</code>) define cooking/techtree/construction goals, targets, timeouts and starting inventories.',
                            '<code class="doc-code">npm run eval &lt;file&gt;</code> spawns one fresh bot per task with <code class="doc-code">MC_TASK + MC_AUTO_START</code> on its own dashboard port, waits for completion/timeout, and collects results.',
                            'Each result lands in <code class="doc-code">experiments/results/&lt;task_id&gt;_agent&lt;n&gt;.json</code> (score, reason, duration); the runner prints a table and writes timestamped summaries \u2014 the regression-safety net for every future behavior change.']) }
                ]
            }
        ]
    };

    // ---------- renderer ----------
    function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

    function findSection(id) {
        for (var ci = 0; ci < BOOK.chapters.length; ci++) {
            var ch = BOOK.chapters[ci];
            for (var si = 0; si < ch.sections.length; si++) {
                if (ch.sections[si].id === id) return { ch: ch, sec: ch.sections[si], ci: ci, si: si };
            }
        }
        return null;
    }

    function showSection(id) {
        var hit = findSection(id);
        if (!hit) return;
        var article = document.getElementById('doc-article');
        if (!article) return;
        article.innerHTML =
            '<h1 class="doc-main-title">' + hit.sec.title.replace(/^\d+\.\d+\.\s*/, '') + '</h1>' +
            '<p class="doc-byline">Minecraft AI Bot Documentation &mdash; Chapter ' + hit.ch.num + ': ' + esc(hit.ch.title) + '</p>' +
            hit.sec.html;
        var area = document.getElementById('mdbook-reading-area');
        if (area) area.scrollTop = 0;
        var links = document.querySelectorAll('.sidebar-toc .toc-link');
        for (var i = 0; i < links.length; i++) {
            links[i].classList.toggle('active', links[i].getAttribute('data-sec') === id);
        }
        try { history.replaceState(null, '', '#' + id); } catch (e) { /* standalone file */ }
    }

    function buildToc() {
        var nav = document.querySelector('.sidebar-toc');
        if (!nav) return;
        var html = '<ol class="toc-list">';
        BOOK.chapters.forEach(function (ch) {
            html += '<li class="toc-section"><a href="#' + ch.sections[0].id + '" class="toc-link section-head" data-sec="' + ch.sections[0].id + '"><strong class="num">' + ch.num + '.</strong> ' + esc(ch.title) + '</a></li>';
            ch.sections.forEach(function (sec) {
                html += '<li class="toc-item"><a href="#' + sec.id + '" class="toc-link" data-sec="' + sec.id + '">' + sec.title + '</a></li>';
            });
        });
        nav.innerHTML = html;
        nav.addEventListener('click', function (e) {
            var a = e.target.closest('a[data-sec]');
            if (!a) return;
            e.preventDefault();
            showSection(a.getAttribute('data-sec'));
        });
    }

    function initBook() {
        var nav = document.querySelector('.sidebar-toc');
        var article = document.getElementById('doc-article');
        if (!nav || !article || nav.getAttribute('data-book-ready')) return;
        nav.setAttribute('data-book-ready', '1');

        var headerTitle = document.querySelector('.sidebar-title');
        if (headerTitle) headerTitle.textContent = BOOK.title;

        buildToc();

        window.addEventListener('hashchange', function () {
            var id = location.hash.slice(1);
            if (findSection(id)) showSection(id);
        });

        var initial = location.hash.slice(1);
        showSection(findSection(initial) ? initial : BOOK.chapters[0].sections[0].id);
    }

    window.BOT_BOOK = BOOK;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initBook);
    } else {
        initBook();
    }

    // ---------- tiny html builders ----------
    function p(inner) { return '<p class="doc-p">' + inner + '</p>'; }
    function ul(items) { return '<ul class="doc-list">' + items.map(function (i) { return '<li>' + i + '</li>'; }).join('') + '</ul>'; }
    function ol(items) { return '<ol class="doc-list doc-ol">' + items.map(function (i) { return '<li>' + i + '</li>'; }).join('') + '</ol>'; }
    function table(head, rows) {
        return '<table class="doc-table"><thead><tr>' +
            head.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
            '</tr></thead><tbody>' +
            rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table>';
    }
})();
