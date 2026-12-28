'use strict';

function normalize(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function isAvailable(status) {
  const value = normalize(status).toUpperCase();
  return /^AVAILABLE\b/.test(value) || /^AVL\b/.test(value) || /\bAVAILABLE[-\s]?\d+\b/.test(value);
}

function extractTrainNumber(text) {
  const match = normalize(text).match(/\b(\d{5})\b/);
  return match ? match[1] : '';
}

function parseAvailabilityText(text, date) {
  const lines = String(text || '').split(/\n|\r/).map(normalize).filter(Boolean);
  const joined = normalize(text);
  const trainNumber = extractTrainNumber(joined);
  const trainName = normalize((lines.find(line => /\b\d{5}\b/.test(line)) || '').replace(/\(?\b\d{5}\b\)?/, '')) || 'Train details unavailable';
  const classes = [];
  const classPattern = /\b(1A|2A|3A|3E|CC|EC|SL|2S|FC)\b[\s:\-–]*((?:AVAILABLE|AVL)(?:[-\s]*\d+)?)/gi;
  let match;
  while ((match = classPattern.exec(joined))) {
    classes.push({ classCode: match[1].toUpperCase(), availability: normalize(match[2]) });
  }
  return classes.filter(row => isAvailable(row.availability)).map(row => ({
    date,
    trainName,
    trainNumber,
    classCode: row.classCode,
    availability: row.availability,
  }));
}

module.exports = { normalize, isAvailable, parseAvailabilityText };
