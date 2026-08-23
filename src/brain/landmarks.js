/**
 * landmarks.js — Spatial Landmark & Location Memory Store
 * Stores and manages named coordinate points (e.g. "home", "mine", "farm") per bot.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '../../memory_db');
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

function getLandmarksPath(agentName) {
  const safeName = (agentName || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(DB_DIR, `landmarks_${safeName}.json`);
}

function loadLandmarks(agentName) {
  const file = getLandmarksPath(agentName);
  if (fs.existsSync(file)) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (_) {}
  }
  return {};
}

function saveLandmarks(agentName, landmarks) {
  const file = getLandmarksPath(agentName);
  try {
    fs.writeFileSync(file, JSON.stringify(landmarks, null, 2), 'utf8');
  } catch (err) {
    console.error(`[landmarks] Error saving landmark file: ${err.message}`);
  }
}

/**
 * Saves a landmark location for the given agent.
 */
function rememberLandmark(agentName, name, position) {
  if (!name || !position) return false;
  const landmarks = loadLandmarks(agentName);
  const key = name.toLowerCase().trim();
  landmarks[key] = {
    name: key,
    x: Math.round(position.x),
    y: Math.round(position.y),
    z: Math.round(position.z),
    savedAt: new Date().toISOString()
  };
  saveLandmarks(agentName, landmarks);
  return landmarks[key];
}

/**
 * Recalls a landmark location for the given agent.
 */
function recallLandmark(agentName, name) {
  if (!name) return null;
  const landmarks = loadLandmarks(agentName);
  const key = name.toLowerCase().trim();
  return landmarks[key] || null;
}

/**
 * Returns all saved landmarks for the given agent.
 */
function listLandmarks(agentName) {
  const landmarks = loadLandmarks(agentName);
  return Object.values(landmarks);
}

module.exports = {
  rememberLandmark,
  recallLandmark,
  listLandmarks
};