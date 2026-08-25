const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const screenshot = require('screenshot-desktop');

let currentFrame = null;
let activeClients = new Set();
let captureTimer = null;
let lastCaptureTime = 0;
let detectedWindowTitle = 'Full Screen Desktop';
let isCapturing = false;
let fpsCount = 0;
let currentFps = 0;

let fpsInterval = setInterval(() => {
  currentFps = fpsCount;
  fpsCount = 0;
}, 1000);
if (fpsInterval.unref) fpsInterval.unref();

// PowerShell script path for fast WinAPI window capture
const psScriptPath = path.join(__dirname, '../../scripts/find_mc_window.ps1');

async function captureNextFrame() {
  if (isCapturing) return;
  isCapturing = true;

  try {
    let frameBuf = null;

    // Strategy 1: Try high-speed WinAPI window capture via PowerShell if script exists
    if (fs.existsSync(psScriptPath)) {
      try {
        frameBuf = await new Promise((resolve) => {
          const ps = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScriptPath], {
            windowsHide: true
          });
          let chunks = [];
          ps.stdout.on('data', (d) => chunks.push(d));
          ps.on('close', (code) => {
            if (code === 0 && chunks.length > 0) {
              const full = Buffer.concat(chunks);
              // Check if output starts with PNG/JPEG header or PowerShell text output
              const text = full.toString('utf8', 0, Math.min(200, full.length));
              if (text.includes('Captured bytes:')) {
                // Read from test_cap.jpg if written
                const capPath = path.join(__dirname, '../../scripts/test_cap.jpg');
                if (fs.existsSync(capPath)) {
                  try {
                    const bytes = fs.readFileSync(capPath);
                    if (bytes.length > 1000) return resolve(bytes);
                  } catch {}
                }
              }
            }
            resolve(null);
          });
          ps.on('error', () => resolve(null));
        });
      } catch {}
    }

    // Strategy 2: High-speed screenshot-desktop fallback
    if (!frameBuf) {
      try {
        frameBuf = await screenshot({ format: 'jpeg' });
        detectedWindowTitle = 'Active Display / Desktop';
      } catch (err) {
        // Retry without format param
        try {
          frameBuf = await screenshot();
        } catch {}
      }
    }

    if (frameBuf && frameBuf.length > 0) {
      currentFrame = frameBuf;
      lastCaptureTime = Date.now();
      fpsCount++;
      broadcastFrame(frameBuf);
    }
  } catch (err) {
    // Ignore frame capture error
  } finally {
    isCapturing = false;
  }
}

function broadcastFrame(buf) {
  const header = `--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${buf.length}\r\n\r\n`;
  for (const res of activeClients) {
    try {
      res.write(header);
      res.write(buf);
      res.write('\r\n');
    } catch {
      activeClients.delete(res);
    }
  }
}

function startCaptureLoop() {
  if (captureTimer) return;
  captureTimer = setInterval(() => {
    if (activeClients.size > 0) {
      captureNextFrame();
    } else {
      // Pause capture when no clients connected
      stopCaptureLoop();
    }
  }, 33); // ~30 FPS
}

function stopCaptureLoop() {
  if (captureTimer) {
    clearInterval(captureTimer);
    captureTimer = null;
  }
}

function handleStreamRequest(req, res) {
  res.writeHead(200, {
    'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Connection': 'close',
    'Access-Control-Allow-Origin': '*'
  });

  activeClients.add(res);

  // Send immediate frame if available
  if (currentFrame) {
    try {
      res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${currentFrame.length}\r\n\r\n`);
      res.write(currentFrame);
      res.write('\r\n');
    } catch {}
  }

  startCaptureLoop();
  // Trigger immediate frame capture
  captureNextFrame();

  req.on('close', () => {
    activeClients.delete(res);
    if (activeClients.size === 0) {
      stopCaptureLoop();
    }
  });
}

function getStreamStatus() {
  return {
    activeClients: activeClients.size,
    fps: currentFps,
    windowTitle: detectedWindowTitle,
    hasFrame: !!currentFrame,
    lastCaptureTime
  };
}

module.exports = {
  handleStreamRequest,
  getStreamStatus,
  captureNextFrame
};
