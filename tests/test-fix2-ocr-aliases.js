// Fix 2 — lookupKnownSender_ on OCR text gives false matches.
//
// OCR text is free-form envelope copy, so only distinctive aliases may
// match it: "SAVE 20% today" matched Save/Valassis, "Giant savings
// inside" matched Giant, and "Ana Lopez" matched DMAchoice. The digest
// sender-name path keeps the full alias list (a short name, not free
// text) — that scoping is deliberate and asserted below.
//
// Run with: node tests/test-fix2-ocr-aliases.js
const h = require('./harness');
const { check, finish } = h;
const ocr = (text) => h.lookupKnownSender_(text, true);
const digestName = (name) => h.lookupKnownSender_(name, false);

// The review's three false matches: none may match on OCR text.
check('OCR "SAVE 20% today" does not match Save/Valassis', ocr('SAVE 20% today') === null);
check('OCR "Giant savings inside" does not match Giant', ocr('Giant savings inside') === null);
check('OCR "Ana Lopez" does not match DMAchoice', ocr('Ana Lopez') === null);
check('OCR bare "Save" does not match Save/Valassis', ocr('Save') === null);
check('OCR bare "Giant" does not match Giant', ocr('Giant') === null);
check('OCR bare "Ana" does not match DMAchoice', ocr('Ana') === null);

// Real OCR text still matches on distinctive aliases.
check('OCR "Valpak coupons SAVE 20% today" matches Valpak',
  ocr('Valpak coupons SAVE 20% today') && ocr('Valpak coupons SAVE 20% today').displayName.indexOf('Valpak') === 0);
check('OCR "Giant Food Stores weekly ad" matches Giant',
  ocr('Giant Food Stores weekly ad') && ocr('Giant Food Stores weekly ad').displayName.indexOf('Giant Food Stores') === 0);
check('OCR "Save.com delivery options" matches Save/Valassis',
  ocr('Save.com delivery options') && ocr('Save.com delivery options').displayName.indexOf('Save / Valassis') === 0);
check('OCR "Valassis Direct Mail" matches Save/Valassis',
  ocr('Valassis Direct Mail') && ocr('Valassis Direct Mail').displayName.indexOf('Save / Valassis') === 0);
check('OCR "OptOutPrescreen.com" matches OptOutPrescreen',
  ocr('OptOutPrescreen.com') && ocr('OptOutPrescreen.com').displayName.indexOf('OptOutPrescreen') === 0);
check('OCR "DMAchoice.org" matches DMAchoice',
  ocr('DMAchoice.org') && ocr('DMAchoice.org').displayName.indexOf('DMAchoice') === 0);
check('OCR "Community Ambulance Association of Ambler" matches Ambler Ambulance',
  ocr('Community Ambulance Association of Ambler') && ocr('Community Ambulance Association of Ambler').displayName.indexOf('Community Ambulance') === 0);
check('OCR "Capital One" matches Capital One',
  ocr('Capital One') && ocr('Capital One').displayName === 'Capital One');
check('OCR unrelated text matches nothing', ocr('First National Bank statement enclosed') === null);

// The digest sender-name path is unchanged by design.
check('digest name "Valpak" still matches', digestName('Valpak') && digestName('Valpak').displayName.indexOf('Valpak') === 0);
check('digest name "Giant" still matches', digestName('Giant') && digestName('Giant').displayName.indexOf('Giant Food Stores') === 0);
check('digest name "Save" still matches', digestName('Save') && digestName('Save').displayName.indexOf('Save / Valassis') === 0);
check('digest name "Ana Lopez" still matches DMAchoice (digest path unchanged)',
  digestName('Ana Lopez') && digestName('Ana Lopez').displayName.indexOf('DMAchoice') === 0);

finish('fix 2 (OCR aliases)');
