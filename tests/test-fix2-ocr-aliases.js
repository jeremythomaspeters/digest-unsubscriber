// Fix 2 — lookupKnownSender_ on OCR text gives false matches.
//
// OCR text is free-form envelope copy, so only distinctive aliases may
// match it: "SAVE 20% today" matched Save/Valassis, "Giant savings
// inside" matched Giant, and "Ana Lopez" matched DMAchoice. The digest
// sender-name path keeps the full alias list (a short name, not free
// text) — but the short generic aliases (save, giant, spectrum, ana)
// only match when the whole digest name equals the alias, so "Save the
// Children", "Giant Eagle", "Spectrum Health" and "Ana Lopez" no longer
// match the wrong company. "Spectrum" also left the OCR alias list:
// "Full Spectrum Lawn Care" matched Spectrum, so OCR now relies on
// "Charter Communications", Spectrum's parent company.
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
// "Spectrum" on its own is not a distinctive OCR alias any more:
// it matched "Full Spectrum Lawn Care". The parent company name is.
check('OCR "Full Spectrum Lawn Care" does not match Spectrum', ocr('Full Spectrum Lawn Care') === null);
check('OCR "Spectrum Internet bill enclosed" does not match Spectrum', ocr('Spectrum Internet bill enclosed') === null);
check('OCR "Charter Communications" matches Spectrum',
  ocr('Charter Communications') && ocr('Charter Communications').displayName.indexOf('Spectrum') === 0);

// The digest sender-name path: short generic aliases need the whole
// name to equal the alias, so other companies with the same word in
// their name no longer match the wrong company.
check('digest name "Save the Children" does not match Save/Valassis', digestName('Save the Children') === null);
check('digest name "Giant Eagle" does not match Giant', digestName('Giant Eagle') === null);
check('digest name "Spectrum Health" does not match Spectrum', digestName('Spectrum Health') === null);
check('digest name "Ana Lopez" does not match DMAchoice', digestName('Ana Lopez') === null);
// The exact names still match.
check('digest name "Valpak" still matches', digestName('Valpak') && digestName('Valpak').displayName.indexOf('Valpak') === 0);
check('digest name "Giant" still matches', digestName('Giant') && digestName('Giant').displayName.indexOf('Giant Food Stores') === 0);
check('digest name "Save" still matches', digestName('Save') && digestName('Save').displayName.indexOf('Save / Valassis') === 0);
check('digest name "Spectrum" still matches', digestName('Spectrum') && digestName('Spectrum').displayName.indexOf('Spectrum') === 0);
check('digest name "Ana" still matches DMAchoice', digestName('Ana') && digestName('Ana').displayName.indexOf('DMAchoice') === 0);
check('digest name "Giant Food" still matches Giant (longer alias)',
  digestName('Giant Food') && digestName('Giant Food').displayName.indexOf('Giant Food Stores') === 0);
check('digest name "Charter Communications" still matches Spectrum',
  digestName('Charter Communications') && digestName('Charter Communications').displayName.indexOf('Spectrum') === 0);

// UnitedHealthcare was missing from the directory entirely, so an
// envelope with "United Healthcare" printed on it fell through to the
// "Company name needed first" card. The name is distinctive, so it
// matches on OCR text as well as on the digest name.
check('OCR "United Healthcare" matches UnitedHealthcare',
  ocr('United Healthcare') && ocr('United Healthcare').displayName === 'UnitedHealthcare');
check('OCR envelope text matches UnitedHealthcare',
  ocr('United Healthcare\nPO Box 1459\nMinneapolis, MN 55440-1459\nLearn more at uhcfeds.com/vision') &&
  ocr('United Healthcare\nPO Box 1459\nMinneapolis, MN 55440-1459\nLearn more at uhcfeds.com/vision').displayName === 'UnitedHealthcare');
check('OCR "UnitedHealthcare" (one word) matches UnitedHealthcare',
  ocr('UnitedHealthcare') && ocr('UnitedHealthcare').displayName === 'UnitedHealthcare');
check('digest name "UnitedHealthcare" matches UnitedHealthcare',
  digestName('UnitedHealthcare') && digestName('UnitedHealthcare').displayName === 'UnitedHealthcare');
check('digest name "UHC" matches UnitedHealthcare',
  digestName('UHC') && digestName('UHC').displayName === 'UnitedHealthcare');

finish('fix 2 (OCR aliases)');
