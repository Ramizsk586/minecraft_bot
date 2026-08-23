#!/usr/bin/env node
// ─── Evaluation Runner ────────────────────────────────────────────────────────
// Runs benchmark tasks (Mindcraft MineCollab-style) against a local Minecraft
// server. Each task launches a fresh bot process with MC_TASK set, waits for it
// to finish (the bot exits after task completion/timeout), and collects the
// result file written by src/tasks/taskManager.js.
//
// Usage:
//   node scripts/runEval.js evals/my_tasks.json [--agent-id 0]
//
// Task file format:
// {
//   "tasks": [
//     { "task_id": "cook_bread_1", "type": "cooking", "timeout": 300,
//       "goal": "Obtain 1 bread", "target": { "bread": 1 },
//       "initial_inventory": { "0": [["wheat",3]] } }
//   ]
// }
// Requires: a running Minecraft server (online-mode=false) and MC_HOST/MC_PORT
// resolvable from the environment (or .env).

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RESULTS_DIR = path.join(ROOT, 'experiments', 'results');

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--agent-id') args.agentId = argv[++i];
    else if (argv[i] === '--username-prefix') args.usernamePrefix = argv[++i];
    else args._.push(argv[i]);
  }
  return args;
}

function loadTaskFile(taskPath) {
  const resolved = path.isAbsolute(taskPath) ? taskPath : path.join(ROOT, taskPath);
  if (!fs.existsSync(resolved)) {
    console.error(`Task file not found: ${resolved}`);
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  const tasks = Array.isArray(data) ? data : data.tasks;
  if (!Array.isArray(tasks) || tasks.length === 0) {
    console.error('Task file must contain a non-empty "tasks" array.');
    process.exit(1);
  }
  return tasks;
}

function runTask(task, agentId, index) {
  return new Promise((resolve) => {
    const username = `${process.env.EVAL_USERNAME_PREFIX || 'EvalBot'}${index}`;
    const childEnv = {
      ...process.env,
      MC_TASK: JSON.stringify(task),
      MC_AUTO_START: 'true',
      AGENT_ID: String(agentId),
      AGENT_NAME: username,
      DASHBOARD_PORT: String(3100 + (index % 500)),
    };
    if (process.env.EVAL_MC_USERNAME || username) {
      childEnv.MC_USERNAME = process.env.EVAL_MC_USERNAME || username;
    }

    const proc = spawn(process.execPath, [path.join(ROOT, 'src', 'bot.js')], {
      cwd: ROOT,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let output = '';
    const collect = (chunk) => { output += chunk.toString(); };
    proc.stdout.on('data', collect);
    proc.stderr.on('data', collect);

    // Hard cap: task timeout + 3 minutes of slack for spawn/teardown
    const slackMs = 3 * 60 * 1000;
    const hardCapMs = ((task.timeout || 300) * 1000) + slackMs;
    const killTimer = setTimeout(() => {
      console.warn(`[Eval] Hard timeout for ${task.task_id}, killing process.`);
      try { proc.kill(); } catch {}
    }, hardCapMs);

    proc.on('exit', () => {
      clearTimeout(killTimer);
      const resultFile = path.join(RESULTS_DIR, `${task.task_id}_agent${agentId}.json`);
      let result = null;
      try {
        if (fs.existsSync(resultFile)) {
          result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
        }
      } catch {}
      if (!result && /Error:/i.test(output.slice(-2000))) {
        result = { taskId: task.task_id, score: 0, reason: 'crashed', timestamp: new Date().toISOString() };
      }
      resolve({ task, result, logTail: output.split('\n').slice(-15).join('\n') });
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args._[0]) {
    console.error('Usage: node scripts/runEval.js <task_file.json> [--agent-id 0]');
    process.exit(1);
  }
  const agentId = parseInt(args.agentId || '0', 10) || 0;
  const tasks = loadTaskFile(args._[0]);

  if (!fs.existsSync(RESULTS_DIR)) fs.mkdirSync(RESULTS_DIR, { recursive: true });

  console.log(`🧪 Running ${tasks.length} task(s) with AGENT_ID=${agentId}...`);
  const outcomes = [];
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    console.log(`\n▶ [${i + 1}/${tasks.length}] ${task.task_id || task.type} (${task.type})`);
    const outcome = await runTask(task, agentId, i);
    outcomes.push(outcome);
    if (outcome.result) {
      console.log(`✔ ${outcome.result.reason} — score ${outcome.result.score}`);
    } else {
      console.log('✖ no result file produced');
      console.log(outcome.logTail);
    }
  }

  // Summary
  const summary = {
    ranAt: new Date().toISOString(),
    agentId,
    total: outcomes.length,
    completed: outcomes.filter(o => o.result?.reason === 'completed').length,
    results: outcomes.map(o => ({
      taskId: o.task.task_id || `${o.task.type}_${o.result?.timestamp}`,
      type: o.task.type,
      score: o.result?.score ?? 0,
      reason: o.result?.reason ?? 'no_result',
    })),
  };
  const avgScore = summary.results.reduce((s, r) => s + r.score, 0) / (summary.total || 1);
  summary.averageScore = Math.round(avgScore * 10) / 10;

  const summaryFile = path.join(RESULTS_DIR, `summary_${Date.now()}.json`);
  fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2), 'utf8');

  console.log('\n══════════ EVAL SUMMARY ══════════');
  for (const r of summary.results) {
    console.log(`${r.taskId.padEnd(30)} ${String(r.score).padStart(5)}  ${r.reason}`);
  }
  console.log(`Completed: ${summary.completed}/${summary.total} | Avg score: ${summary.averageScore}`);
  console.log(`Summary saved to ${path.relative(process.cwd(), summaryFile)}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
