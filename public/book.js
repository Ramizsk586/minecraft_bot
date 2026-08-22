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
                        ul(['<b>Reactive layer:</b> <code class="doc-code">src/brain/cortex.js</code> ticks every 1\u20133 s and always keeps the bot alive (flee, eat, fight, swim, recover).',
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
                        ['<code class="doc-code">src/worldState.js</code>', 'Formatted world snapshot fed to the LLM'],
                        ['<code class="doc-code">src/utils.js</code>', 'Tool selection, safe digging, drop collection, JSON extraction'],
                        ['<code class="doc-code">src/utils/pathfinderHooks.js</code>', 'Movement cost hooks, stall detection, door handling'],
                        ['<code class="doc-code">src/actions/</code>', 'Executable actions registered on <code class="doc-code">bot.executeAction</code>'],
                        ['<code class="doc-code">src/brain/</code>', 'Survival brain: cortex, combat, defense, eating, crafting, mining, memory, RL'],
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
                        p('On <code class="doc-code">spawn</code>: Movements tuned (canSwim/sprint), <code class="doc-code">bot.executeAction = createExecutor(bot)</code> attached, library registries initialized (<code class="doc-code">libraryData.init</code>, <code class="doc-code">miningRules.init</code>, <code class="doc-code">itemNameResolver.init</code>), then <code class="doc-code">brain.init(bot,{owner})</code>, <code class="doc-code">pathfinderHooks.applyHooks(bot)</code>, HUD tracker, <code class="doc-code">memory.init(bot)</code>, <code class="doc-code">recovery.setupAutoRecovery</code> + snapshot restore, and <code class="doc-code">modes.startModesLoop</code>.') },
                    { id: 's3-2', title: '3.2. Chat Pipeline & Commands', html: p('The <code class="doc-code">chat</code> event handler filters self-messages, gates on owner, then splits:') +
                        ol(['Non-command text \u2192 <code class="doc-code">brain.chat.tryHandleChat()</code> canned replies with cooldowns.',
                            '<code class="doc-code">!</code> commands \u2192 <code class="doc-code">handleCommand()</code>: built-ins first, then <code class="doc-code">brain.tryHandle()</code> regex interceptors (instant, no LLM), else full LLM path.',
                            'Dashboard terminal \u2192 socket <code class="doc-code">command</code> event re-emitted as owner chat or run via <code class="doc-code">bot.chat()</code>.']) },
                    { id: 's3-3', title: '3.3. The LLM Brain (askAI)', html: p('When no interceptor matches, <code class="doc-code">askAI()</code> runs. Steps:') +
                        ol(['Push user message + a status diff (<code class="doc-code">hudTracker.generateDiff()</code>, falls back to <code class="doc-code">worldState.getWorldState()</code>) into <code class="doc-code">global.conversationHistory</code> (trimmed to 20 turns).',
                            'Retrieve related memories via <code class="doc-code">memory.searchRelevant(msg, 5)</code> (location-biased for where/home questions).',
                            'Crafting-related questions get official recipe knowledge appended.',
                            'POST to <code class="doc-code">&lt;apiBase&gt;/chat/completions</code> with SYSTEM_PROMPT (+persona, Claude cache-control), temperature 0.2, max 512 tokens, strict JSON response schema; retries once on empty output.',
                            'Parse response (<code class="doc-code">utils.extractJson()</code> fallback): apply <code class="doc-code">manage_memories</code> ops (ADD:/DELETE:/UPDATE:), wrap the plan into a TaskNode tree, execute via <code class="doc-code">coder.execute(bot, () =&gt; treeExecutor.run(root))</code>.',
                            'Failures are fed back into conversation history so the next turn can correct course.']) +
                        p('The SYSTEM_PROMPT embeds the full action catalog from <code class="doc-code">src/actions/</code> plus guidelines and memory-management instructions.') },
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
                    { id: 's4-0', title: '4.0. Overview', html: p('<code class="doc-code">src/brain/cortex.js</code> (~2000 lines) replaces independent per-behavior loops with one unified tick. Every 1\u20133 seconds it scores the situation, builds candidate actions, lets RL nudge the choice, and executes the winner under a priority lock.') },
                    { id: 's4-1', title: '4.1. The Tick Loop & Priorities', html: ul(['<code class="doc-code">PRIORITIES</code>: idle 10 \u2192 combat 75, flee 85, swim 90, stuck_recovery 100.',
                        'Per-action cooldowns (<code class="doc-code">ACTION_COOLDOWNS</code>) prevent spam; repeated failures raise backoff inside <code class="doc-code">markActionFinished()</code> (max 3 tries).',
                        'Tick interval adapts: ~1 s while in danger, ~3 s when safe (<code class="doc-code">scheduleNextTick()</code>).',
                        'Ticks are skipped while the bot is executing user activity or thinking, avoiding fights over control.']) },
                    { id: 's4-2', title: '4.2. Situation Assessment', html: p('<code class="doc-code">assessSituation()</code> computes a 0\u2013100 survival score from weighted inputs:') +
                        table(['Signal', 'Weight', 'Source'], [
                            ['Health', '30', 'bot.health'],
                            ['Hunger', '20', 'bot.food'],
                            ['Threat', '25', '<code class="doc-code">mineBrain.scanThreatLevel().winProbability</code>'],
                            ['Armor', '10', '<code class="doc-code">getArmorScore()</code>'],
                            ['Weapon', '10', '<code class="doc-code">attackBrain.pickBestWeapon()</code>'],
                            ['Environment', '5', 'biome risk flags + inventory pressure (<code class="doc-code">inventoryManager.getInventoryPressure()</code>)']]) },
                    { id: 's4-3', title: '4.3. Candidate Actions', html: p('<code class="doc-code">selectAction()</code> assembles candidates such as <code class="doc-code">death_recovery</code>, <code class="doc-code">collect_dropped_items</code>, <code class="doc-code">swim_safety/reach_shore</code>, <code class="doc-code">creeper_evac</code>, <code class="doc-code">flee_and_eat</code>, <code class="doc-code">combat</code>, <code class="doc-code">eat_emergency/eat_critical</code>, <code class="doc-code">equip_torch_night</code>, <code class="doc-code">night_safety</code> (sleep/place bed/build shelter; refuses beds in Nether/End), <code class="doc-code">procure_food</code>, <code class="doc-code">craft_tools</code>/<code class="doc-code">upgrade_tools</code> (logs\u2192planks\u2192sticks\u2192table\u2192wooden pick\u2192cobble\u2192stone\u2192iron\u2192diamond), <code class="doc-code">starter_build</code> (builds the <code class="doc-code">home</code> blueprint and remembers "Starter Base"), <code class="doc-code">craft_armor/shield</code>, <code class="doc-code">gather_resources</code>, <code class="doc-code">cook_food</code>, <code class="doc-code">farm</code>, and <code class="doc-code">ai_supervisor</code> (LLM autonomy hand-off) ending in <code class="doc-code">idle</code> behaviors.') },
                    { id: 's4-4', title: '4.4. Locks, Preemption & RL in the Loop', html: p('Every execution wraps in <code class="doc-code">brainCoordinator</code> locks (<code class="doc-code">acquire/release/renew</code>): higher-priority work preempts lower (combat token <code class="doc-code">\u0027combat\u0027</code>, defense signals via <code class="doc-code">cortex.signalExternalAction(\u0027defance_combat\u0029, 75)</code>).') +
                        p('Around each action, the tick takes an RL snapshot (<code class="doc-code">rlCritic.takeSnapshot</code>), executes, then records the experience (<code class="doc-code">recordExperience</code>) whose reward updates the Q-table (<code class="doc-code">rlEngine.updateQValue</code>) and tunes exploration (<code class="doc-code">recommendEpsilon</code>). Blocked autonomy loops get rerouted via <code class="doc-code">maybeRerouteAutonomyFromBlock()</code>; persistent confusion escalates to the LLM (<code class="doc-code">maybeAskCoreLLMForDirection</code>).') }
                ]
            },
            {
                id: 'c5', num: 5, title: 'Survival Behaviors',
                sections: [
                    { id: 's5-0', title: '5.0. Overview', html: p('Each file in <code class="doc-code">src/brain/</code> is a specialist the cortex can call. They share the vocabulary of threats, food values, tool tiers and recipes defined in their lookup tables.') },
                    { id: 's5-1', title: '5.1. Combat Engine \u2014 attack.js', html: p('<code class="doc-code">startAttack(bot, target, options)</code> runs an internal 550 ms loop handling approach/strafe, shield blocking against ranged/explosive mobs (<code class="doc-code">setShieldBlocking</code>), tunneling toward buried targets (<code class="doc-code">digTowardTarget</code>), bow aim prediction (<code class="doc-code">predictTargetPosition/fireRanged</code>), retreat below 7 HP that forces eating, creeper blast evacuation (<code class="doc-code">evacuateCreeperBlast</code>), auto-retarget on slime splits, taunt lines, and a 20 s timeout. Weapon scoring lives in <code class="doc-code">WEAPON_DB</code> + <code class="doc-code">rankWeapons/pickBestWeapon/equipBestWeapon</code>; helpers: <code class="doc-code">findNearbyHostile, describeEntity, stopAttack, combatReport</code>.') },
                    { id: 's5-2', title: '5.2. Auto-Defense \u2014 defance.js', html: p('Event-driven retaliation. <code class="doc-code">startAutoDefance()</code> hooks <code class="doc-code">health</code>, <code class="doc-code">entityHurt</code>, <code class="doc-code">entityGone</code>, <code class="doc-code">death</code>. On damage, <code class="doc-code">handleIncomingAttack()</code> identifies the attacker (<code class="doc-code">isLikelyThreat/selectAttacker</code> using <code class="doc-code">library/data.getMobInfo</code> threat ratings \u22654), ensures a weapon (<code class="doc-code">craftBrain.ensureCombatKit</code>), eats if starving, then starts an attack under the cortex lock; when the mob dies, <code class="doc-code">onEntityGone()</code> chains to the next nearby hostile.') },
                    { id: 's5-3', title: '5.3. Eating & Food \u2014 eat.js', html: p('A full <code class="doc-code">FOOD_DB</code> (hunger/saturation/harmful effects) powers <code class="doc-code">calculateEfficiency()</code> (saturation-per-hunger \u00d7 waste penalty \u00d7 safety bonus) and ranking (<code class="doc-code">rankFoods/pickBestFood/pickBestImmediateFood</code>). <code class="doc-code">eat(bot,{itemName,force,silent})</code> de-duplicates concurrent attempts (<code class="doc-code">_eatInFlight</code>) and walks a fallback chain: requested item \u2192 best food \u2192 cook first (<code class="doc-code">cook.cookBestFood</code>) \u2192 craft food (<code class="doc-code">craftFoodIfPossible</code>) \u2192 hunt (<code class="doc-code">huntPassiveFood/huntMobForDrop</code>). <code class="doc-code">startAutoEat</code> is deprecated \u2014 the cortex owns eating decisions now.') },
                    { id: 's5-4', title: '5.4. Crafting Planner \u2014 craft.js', html: p('Static <code class="doc-code">RECIPES</code> use material placeholders (<code class="doc-code">_logs/_planks/_sticks/_material</code>) resolved across tiers (<code class="doc-code">MATERIAL_TIERS</code>, wood/stone/iron/diamond/netherite). The planner <code class="doc-code">resolveDependencies(bot,item,count)</code> recursively produces ordered steps from the virtual inventory \u2014 including coal\u2194charcoal fallback and smelting detection. Execution (<code class="doc-code">craft()</code>, <code class="doc-code">executeCraftStep</code>) places temporary tables/furnaces (<code class="doc-code">ensureCraftingTable, trackTemporaryStation</code>) and cleans them up afterwards. Convenience: <code class="doc-code">gearUp(), ensureCombatKit(), ensureWeapon(), ensureArmor(), craftBestTiered(), craftReport()</code>.') },
                    { id: 's5-5', title: '5.5. Mining Brain \u2014 mine.js', html: p('Two jobs: threat assessment and resource runs. <code class="doc-code">scanThreatLevel(bot)</code> combines <code class="doc-code">MOB_LETHALITY</code> \u00d7 distance factors vs own combat power (<code class="doc-code">calculateBotCombatPower</code>) into <code class="doc-code">{level, winProbability, shouldFight, shouldFlee, creeperDanger}</code>. Tree work uses graph search (<code class="doc-code">findTreeRoot/findWholeTree/findConnectedLogs, cutTreeSafely</code>). The driver <code class="doc-code">runMineDecision()</code> (wood/mixed mode via <code class="doc-code">setMiningMode</code>) sequences progression (<code class="doc-code">ensureProgression</code>), retreats, one-by-one fights, soft-target mining, and wandering.') },
                    { id: 's5-6', title: '5.6. Water Safety & Stuck Watchdog', html: p('<code class="doc-code">swim.js</code>: <code class="doc-code">isWaterlogged/isDrowningRisk/swimToSafety(bot,{radius})</code> pathfinds to dry land or surfaces the bot mid-combat.') +
                        p('<code class="doc-code">stuck.js</code> polls every 2 s with a condition\u2192recovery table: lava(1), suffocation(2), void fall(3), drowning(4), hole(5) \u2014 tower up with <code class="doc-code">findTowerBlock/equipTowerBlock</code> \u2014 open pit(6), pathfinder loop(7) \u2014 pause/resume + saved-goal retry, emitting <code class="doc-code">stuckRecovered/stuckGiveUp</code>.') },
                    { id: 's5-7', title: '5.7. Support Modules', html: ul(['<b><code class="doc-code">modeController.js / modes.js</code></b> \u2014 500 ms loop registering <code class="doc-code">self_preservation</code> (prio 90, drown-jump) and <code class="doc-code">self_defense</code> (prio 80, hostile within 5 blocks \u2192 equip + attack).',
                        '<b><b><code class="doc-code">goalReadiness.js</code></b> \u2014 <code class="doc-code">getCraftReadiness/getBuildReadiness/evaluateActionReadiness</code> compute missing materials so autonomy avoids doomed plans.',
                        '<b><b><code class="doc-code">hudTracker.js</code></b> \u2014 markdown [STATUS UPDATE] diffs (health/food deltas, movement, inventory changes, biome change) injected into prompts.',
                        '<b><code class="doc-code">inventoryManager.js</b></b> \u2014 keep-lists and reserved amounts (torches 16, cobblestone 32); <code class="doc-code">getInventoryPressure()</code> flags cleanup at \u22644 empty slots.',
                        '<b><code class="doc-code">miningRules.js</b></b> \u2014 block\u2192tool/tier requirements (<code class="doc-code">BLOCK_TOOL_REQUIREMENTS</code>), <code class="doc-code">checkToolForBlock()</code> \u2192 {canMine, willDrop}, suggestions for replacement tools.',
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
                        ['find_block', 'Report nearest block coords'],
                        ['sequence', 'Run nested step list']]) },
                    { id: 's8-2', title: '8.2. Building & Blueprints \u2014 building.js, builder.js, builder_utils.js', html: ul(['<b>Low level (building.js):</b> place (auto-craft shortfall via <code class="doc-code">ensureBlocks</code>), build cuboid walls/floor/shell, fill box, wall along a Bresenham line, clear area top-down, template houses (basic/cottage/bunker). Interruptible via <code class="doc-code">bot.interrupt_code</code>.',
                        '<b>Blueprint engine (builder.js):</b> loads JSON templates from <code class="doc-code">library/builds/</code> (home, farm, animal_pen, storage_hut, cooking_shack, ironfarm, watch_tower) or <code class="doc-code">templates/</code> uploads; <code class="doc-code">getMaterialStatus</code> diffs required vs held; <code class="doc-code">gatherMaterialsForBlueprint</code> auto-gathers + crafts; staged construction foundation\u2192floor\u2192walls\u2192roof with special finishes (farm/ironfarm).',
                        '<b>Utilities (builder_utils.js):</b> facing rotation transforms, <code class="doc-code">validateStructure</code> scoring vs blueprint (% match), <code class="doc-code">repairStructure</code>, <code class="doc-code">captureWorldStructure</code> to scan real regions back into blueprint JSON. Actions: house_plan, build_house (remembers location), validate_build, repair_build, capture_blueprint.']) },
                    { id: 's8-3', title: '8.3. Mining \u2014 mining.js', html: p('Actions: <code class="doc-code">mine</code> (locate vein, dig N), <code class="doc-code">strip_mine</code> (1\u00d72 tunnel + torch placement via <code class="doc-code">placeTorchForLight</code>), <code class="doc-code">chop_tree</code> (whole-tree felling via <code class="doc-code">findWholeTree</code>), <code class="doc-code">gather_wood</code> (biome-aware logs + sapling replant). Helpers handle tool equipping (<code class="doc-code">equipBestTool</code>), hold-position digging, auto tool upgrades (<code class="doc-code">tryUpgradeTool/tryAutoCraftTool</code>).') },
                    { id: 's8-4', title: '8.4. Farming \u2014 farming.js', html: p('Actions: <code class="doc-code">create_farm</code> (till + plant plot), plant, harvest (+replant), farm_cycle (continuous harvest/replant loop), auto_eat, craft_food (craft or smelt cooked foods).') },
                    { id: 's8-5', title: '8.5. Inventory & Chests \u2014 inventory.js', html: p('Actions: deposit, deposit_all (keep-list aware), inventory_cleanup (toss junk per <code class="doc-code">inventoryManager</code>), withdraw, inventory_list, sort_inventory \u2014 all operating on nearest chest containers.') },
                    { id: 's8-6', title: '8.6. Trading \u2014 trading.js', html: p('<code class="doc-code">show_trades</code> walks to a villager, opens the trade window, lists offers with profession parsing from metadata; <code class="doc-code">trade</code> verifies resources (<code class="doc-code">hasResources</code>) and executes the trade N times.') }
                ]
            },
            {
                id: 'c9', num: 9, title: 'Movement & Pathfinding',
                sections: [
                    { id: 's9-0', title: '9.0. Overview', html: p('Navigation is mineflayer-pathfinder plus a hook layer in <code class="doc-code">src/utils/pathfinderHooks.js</code> that teaches the pathfinder about this bot\u2019s specific fears: stalls, hostile mobs, lava and deep holes.') },
                    { id: 's9-1', title: '9.1. Cost Hooks', html: p('<code class="doc-code">applyHooks(bot)</code> patches <code class="doc-code">bot.pathfinder.setMovements</code> injecting four penalty areas:') +
                        ul(['<b>stallPenaltyHook</b> \u2014 growing penalty at recorded stuck positions (5-min expiry)',
                            '<b>mobHazardHook</b> \u2014 hostiles/creeper proximity penalties unless already fighting',
                            '<b>lavaFirePenaltyHook</b> \u2014 8000 for lava/fire/cactus tiles, 3500 adjacent',
                            '<b>deepHolePenaltyHook</b> \u2014 4500 over drops of 3+ air blocks']) },
                    { id: 's9-2', title: '9.2. Stall Detection & Doors', html: p('A 500 ms watchdog detects &lt;0.15 movement for &gt;2.5 s \u2192 <code class="doc-code">bot.recordStall(pos)</code> + forced goal recalculation. A 350 ms door sensor auto-opens closed doors/gates/trapdoors ahead while walking, and a <code class="doc-code">blockUpdate</code> listener recalculates paths when doors change state. Everything cleans up on <code class="doc-code">\u0027end\u0027</code>.') },
                    { id: 's9-3', title: '9.3. Movement Profiles', html: p('<code class="doc-code">configureMovements(bot,{canDig,dangerLevel,\u2026})</code> builds fresh Movements per mission: sprint/parkour toggles, swimming, and avoidance sets (chests, crafting tables, furnaces kept intact). Simple point navigation elsewhere goes through <code class="doc-code">library/modules/searchNavigation.navigateToPosition()</code>.') }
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
                    { id: 's10-4', title: '10.4. Game Data Lookups', html: p('<code class="doc-code">library/data.js</code> answers "what drops X", "who drops Y", "recipe for Z" from <code class="doc-code">modules/irems/{blockDropMap,mobMap,craft}.json</code>, preferring the live registry. <code class="doc-code">itemNameResolver.resolveItemName()</code> maps fuzzy names (wood\u2192oak_log, steak\u2192cooked_beef) via aliases \u2192 registry exact \u2192 fuzzy word-overlap \u226570%. Geometry helpers live in <code class="doc-code">calc.js</code> (distance2D/3D, yaw/pitch aiming).') }
                ]
            },
            {
                id: 'c11', num: 11, title: 'Cooking & Food',
                sections: [
                    { id: 's11-0', title: '11.0. Overview', html: p('<code class="doc-code">src/cook/index.js</code> automates everything furnace-shaped: finding, placing, fueling, smelting and cleaning up \u2014 exposed as the <code class="doc-code">cookBestFood</code>/<code class="doc-code">smeltBestOre</code> skills the brain and LLM can call.') },
                    { id: 's11-1', title: '11.1. Furnace Controller Flow', html: ol(['<code class="doc-code">findNearbyCookingBlock()</code> \u2014 smoker \u2192 blast furnace \u2192 furnace within 16 blocks.',
                        '<code class="doc-code">ensureFurnacePlaced()</code> \u2014 none found? auto-craft one, clear the spot, place at feet+1, remember as <code class="doc-code">_temporaryCookingFurnace</code>.',
                        '<code class="doc-code">ensureFuel()</code> \u2014 coal/charcoal/coal_block/planks/stick; crafts planks from logs if empty-handed.',
                        '<code class="doc-code">smeltItem(input,count)</code> \u2014 open furnace UI, load input + ~1 fuel per 8 items, poll output slot (10 s/item cap), collect results, retrieve temp furnace.',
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
                    { id: 's13-0', title: '13.0. Overview', html: p('<code class="doc-code">src/dashboard/server.js</code> serves <code class="doc-code">public/</code> on port 3000, mirrors console output over Socket.IO (<code class="doc-code">log</code> events, buffer 100), throttles bot telemetry into <code class="doc-code">state</code> (health/food/pos/task/inventory), and accepts controls (<code class="doc-code">start-bot</code>, <code class="doc-code">save-settings</code> rewriting .env, <code class="doc-code">command</code>, <code class="doc-code">stop</code>).') +
                        p('The UI tabs: Dashboard (stats/status), Terminal (log + commands), Inventory & Crafting (texture-atlas grids), Upload (structure templates), Knowledge (this reader), Settings (provider/persona/RL config).') },
                    { id: 's13-1', title: '13.1. HTTP API', html: table(['Route', 'Purpose'], [
                        ['GET /api/knowledge', 'List memories (memory_map.json + vectra data.json)'],
                        ['POST /api/knowledge', 'Insert memory via memoryBank.insertMemory'],
                        ['DELETE /api/knowledge/:shortId', 'Delete MEM-id from both stores'],
                        ['GET /api/textures[...]', 'Atlas metadata (blocks/items/food)'],
                        ['GET /api/structures', 'List uploaded blueprints'],
                        ['POST /api/upload-structure', 'Save blueprint JSON to templates/'],
                        ['GET /api/rl/status', 'Autonomy mode, epsilon, rewards'],
                        ['POST /api/rl/config', 'Set llm|rl mode / epsilon'],
                        ['POST /api/provider/test', 'Probe provider connectivity'],
                        ['POST /api/persona/process', 'Generate/improve persona via LLM']]) },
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
