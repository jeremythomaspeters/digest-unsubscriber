// The name and address card takes each part separately: first /
// middle / last name and street / apartment / city / state / ZIP.
// The stored values stay the same single strings ("Alex Taylor
// Morgan", "123 Main St APT 4, Springfield, IL 62701"), so
// the opt-out drafts, the three-line display, and the own-address
// checks all keep working — the form only splits them apart for
// editing and joins them back on save. The middle name matters
// beyond the form: saving it makes the stored name match the name
// printed on his mail ("ALEX TAYLOR MORGAN"), so the add-on
// recognises it as his instead of reading it as a sender.
// Run with: node tests/test-profile-form-fields.js
const h = require('./harness');
const { check, finish, stubs } = h;

// --- Name split / join ---

check('name splits into first, middle, last',
  JSON.stringify(h.splitPersonName_('Alex Taylor Morgan'))
  === JSON.stringify({ first: 'Alex', middle: 'Taylor', last: 'Morgan' }));
check('name without a middle name splits cleanly',
  JSON.stringify(h.splitPersonName_('Alex Morgan'))
  === JSON.stringify({ first: 'Alex', middle: '', last: 'Morgan' }));
check('a single-word name is the first name',
  JSON.stringify(h.splitPersonName_('Madonna'))
  === JSON.stringify({ first: 'Madonna', middle: '', last: '' }));
check('an empty name splits to blanks',
  JSON.stringify(h.splitPersonName_(''))
  === JSON.stringify({ first: '', middle: '', last: '' }));
check('name parts join back, with and without a middle name',
  h.joinPersonName_('Alex', 'Taylor', 'Morgan') === 'Alex Taylor Morgan'
  && h.joinPersonName_('Alex', '', 'Morgan') === 'Alex Morgan');

// --- Address split / join ---

check('address splits into street, apartment, city, state, ZIP',
  JSON.stringify(h.splitMailingAddress_('123 Main St APT 4, Springfield, IL 62701'))
  === JSON.stringify({ street: '123 Main St', apartment: 'APT 4', city: 'Springfield', state: 'IL', zip: '62701' }));
check('generic address splits the same way',
  JSON.stringify(h.splitMailingAddress_('123 Main St APT 4, Springfield, IL 62701'))
  === JSON.stringify({ street: '123 Main St', apartment: 'APT 4', city: 'Springfield', state: 'IL', zip: '62701' }));
check('address without an apartment leaves it blank',
  JSON.stringify(h.splitMailingAddress_('123 Main St, Springfield, IL 62701'))
  === JSON.stringify({ street: '123 Main St', apartment: '', city: 'Springfield', state: 'IL', zip: '62701' }));
check('apartment as its own comma part is found',
  JSON.stringify(h.splitMailingAddress_('123 Main St, APT 4, Springfield, IL 62701'))
  === JSON.stringify({ street: '123 Main St', apartment: 'APT 4', city: 'Springfield', state: 'IL', zip: '62701' }));
check('state and ZIP as separate parts are found',
  JSON.stringify(h.splitMailingAddress_('123 Main St APT 4, Springfield, IL, 62701'))
  === JSON.stringify({ street: '123 Main St', apartment: 'APT 4', city: 'Springfield', state: 'IL', zip: '62701' }));
check('newline-separated address splits the same way',
  JSON.stringify(h.splitMailingAddress_('123 Main St APT 4\nSpringfield\nIL\n62701'))
  === JSON.stringify({ street: '123 Main St', apartment: 'APT 4', city: 'Springfield', state: 'IL', zip: '62701' }));
check('address parts join back to the stored form',
  h.joinMailingAddress_('123 Main St', '4', 'Springfield', 'IL', '62701')
  === '123 Main St APT 4, Springfield, IL 62701'
  && h.joinMailingAddress_('123 Main St', '4', 'Springfield', 'IL', '62701')
  === '123 Main St APT 4, Springfield, IL 62701'
  && h.joinMailingAddress_('123 Main St', '', 'Springfield', 'IL', '62701')
  === '123 Main St, Springfield, IL 62701');
check('an APT prefix typed into the box never doubles up',
  h.joinMailingAddress_('123 Main St', 'APT 4', 'Springfield', 'IL', '62701')
  === '123 Main St APT 4, Springfield, IL 62701');
check('split then join round-trips the stored address',
  h.joinMailingAddress_(
    ...Object.values(h.splitMailingAddress_('123 Main St APT 4, Springfield, IL 62701')))
  === '123 Main St APT 4, Springfield, IL 62701');

// --- Reading the form back ---

const FULL_FORM = {
  firstName: 'Alex', middleName: 'Taylor', lastName: 'Morgan',
  streetAddress: '123 Main St', apartment: '4',
  city: 'Springfield', state: 'IL', zipCode: '62701',
};
const readFull = h.readProfileFormInput_(FULL_FORM);
check('full form reads back as the stored name and address',
  readFull.name === 'Alex Taylor Morgan'
  && readFull.address === '123 Main St APT 4, Springfield, IL 62701'
  && readFull.complete === true);
check('a missing last name is incomplete',
  h.readProfileFormInput_({ ...FULL_FORM, lastName: '' }).complete === false);
check('a missing ZIP code is incomplete',
  h.readProfileFormInput_({ ...FULL_FORM, zipCode: '' }).complete === false);
check('middle name and apartment are optional',
  h.readProfileFormInput_({ ...FULL_FORM, middleName: '', apartment: '' }).complete === true);
check('older single-field submissions still work',
  JSON.stringify(h.readProfileFormInput_({ userName: 'Alex Morgan', userAddress: '123 Main St APT 4, Springfield, IL 62701' }))
  === JSON.stringify({ name: 'Alex Morgan', address: '123 Main St APT 4, Springfield, IL 62701', complete: true }));

// --- The form card itself ---

stubs.userProps.setProperty('DU_USER_NAME', 'Alex Morgan');
stubs.userProps.setProperty('DU_USER_ADDRESS', '123 Main St APT 4, Springfield, IL 62701');
const card = h.buildAddressFormCard_({});
const inputs = {};
const inputTitles = {};
const inputHints = {};
for (const section of card.sections) {
  for (const widget of section.widgets) {
    if (widget.kind === 'textInput') {
      inputs[widget.fieldName] = widget.value;
      inputTitles[widget.fieldName] = widget.title;
      inputHints[widget.fieldName] = widget.hint;
    }
  }
}
check('form has one box per part, pre-filled from what is saved',
  inputs.firstName === 'Alex'
  && inputs.middleName === ''
  && inputs.lastName === 'Morgan'
  && inputs.streetAddress === '123 Main St'
  && inputs.apartment === 'APT 4'
  && inputs.city === 'Springfield'
  && inputs.state === 'IL'
  && inputs.zipCode === '62701');
check('the apartment box is named for secondary unit designators',
  inputTitles.apartment === 'Secondary Unit Designator');
check('the apartment hint shows Rear and Side as examples',
  inputHints.apartment.indexOf('REAR') !== -1
  && inputHints.apartment.indexOf('SIDE') !== -1);
check('form has no single full-name or free-text address box',
  !('userName' in inputs) && !('userAddress' in inputs));

// --- Saving from the form ---

const saved = h.handleSaveProfileOnly({ formInput: FULL_FORM, parameters: {} });
check('saving the form stores the joined name and address',
  stubs.userProps.getProperty('DU_USER_NAME') === 'Alex Taylor Morgan'
  && stubs.userProps.getProperty('DU_USER_ADDRESS') === '123 Main St APT 4, Springfield, IL 62701'
  && saved.notification.text === 'Saved mailing info.');

finish('the name and address card takes each part separately');
