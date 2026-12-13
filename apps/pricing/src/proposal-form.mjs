import {customerText} from './customer-text.mjs';
import {addressKey} from './tax.mjs';

const identity = [
  ['project', 'Project name', 120], ['customer', 'Customer or general contractor', 200],
  ['projectInfo.contact', 'Project contact', 200], ['email', 'Customer email', 200],
  ['preparedBy', 'Prepared by', 200], ['date', 'Quote date (YYYY-MM-DD)', 10],
  ['validUntil', 'Valid through (YYYY-MM-DD)', 10],
  ['projectInfo.cabinetLine', 'Cabinet line', 200],
  ['projectInfo.proposalFinish', 'Finish on proposal', 200],
  ['projectInfo.apartments', 'Actual apartments', 6],
  ['tax.address.street', 'Delivery street', 200], ['tax.address.city', 'Delivery city', 100],
  ['tax.address.state', 'Delivery state (two letters)', 2], ['tax.address.zip', 'Delivery ZIP', 10],
  ['projectInfo.addressEvidence', 'Delivery address source', 500]
];

const scope = [
  ['customerSections.included', 'Included scope', 2500],
  ['customerSections.basis', 'Pricing basis', 2500],
  ['customerSections.substitutions', 'Substitutions', 2500],
  ['customerSections.exclusions', 'Exclusions', 2500],
  ['customerSections.addenda', 'Addenda', 1000],
  ['projectInfo.finishBasis', 'Finish and locations', 2500],
  ['projectInfo.mixEvidence', 'Quantity source and reconciliation', 2500],
  ['projectInfo.pricingAllowanceBasis', 'Pricing allowance', 2500]
];

export function validProposalDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

const fields = [...identity, ...scope];
const reference = 'vulpine-proposal-v1.reference';
const fieldName = key => 'vulpine-proposal-v1.' + key.replaceAll('.', '_');
const read = (state, key) => key.split('.').reduce((value, part) => value?.[part], state);
const pdfText = value => String(value ?? '').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e\xa0-\xff\n]/gu, '?');

export async function addProposalForm(PDFLib, doc, state, data) {
  const {StandardFonts, rgb} = PDFLib;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const ink = rgb(.13, .14, .13), border = rgb(.69, .70, .72), fill = rgb(.96, .97, .99);

  function page(title) {
    const p = doc.addPage([612, 792]);
    p.drawText(title, {x: 36, y: 744, size: 21, font: bold, color: ink});
    p.drawText('INTERNAL DRAFT  |  Save this PDF and import changes into the pricing app.', {
      x: 36, y: 716, size: 10, font, color: ink
    });
    return p;
  }

  function input(p, [key, label, max], y, height) {
    p.drawText(label, {x: 36, y, size: 10, font: bold, color: ink});
    const field = form.createTextField(fieldName(key));
    field.setMaxLength(max);
    if (height > 24) field.enableMultiline();
    const value=read(state,key);
    field.setText(pdfText(data?customerText(value,data):value).slice(0,max));
    field.addToPage(p, {x: 36, y: y - height - 5, width: 540, height, font, borderColor: border, backgroundColor: fill});
    field.setFontSize(10);
    field.updateAppearances(font);
  }

  const details = page('Proposal details');
  const id = form.createTextField(reference);
  id.setText(pdfText(state.quoteId));
  id.enableReadOnly();
  id.addToPage(details, {x: 36, y: 667, width: 540, height: 20, font, borderColor: border});
  details.drawText('Quote reference', {x: 36, y: 692, size: 10, font: bold, color: ink});
  identity.forEach((field, index) => input(details, field, 644 - index * 40, 20));
  for (let index = 0; index < scope.length; index += 4) {
    const section = page(index === 0 ? 'Scope and terms' : 'Addenda and pricing details');
    scope.slice(index, index + 4).forEach((field, row) => input(section, field, 676 - row * 158, 130));
  }
}

export async function createProposalForm(PDFLib, state) {
  const doc = await PDFLib.PDFDocument.create();
  doc.setTitle('Editable proposal worksheet - ' + state.quoteId);
  await addProposalForm(PDFLib, doc, state);
  return doc.save();
}

export async function readProposalForm(PDFLib, bytes, state, data={}) {
  const doc = await PDFLib.PDFDocument.load(bytes, {updateMetadata: false});
  const form = doc.getForm();
  if (form.getFieldMaybe(reference)?.getText?.() !== pdfText(state.quoteId)) {
    throw Error('Select an editable proposal PDF for the open quote.');
  }

  const next = structuredClone(state);
  for (const [key, label, max] of fields) {
    const field = form.getFieldMaybe(fieldName(key));
    if (!field?.getText) throw Error('The PDF is missing the field for ' + label + '.');
    let value = (field.getText() || '').replace(/\r\n?/g, '\n').trim();
    const original=read(state,key);
    if ([original,customerText(original,data)].some(text=>value===pdfText(text).slice(0,max).trim())) continue;
    if (value.length > max) throw Error(label + ' is too long.');
    if (key === 'projectInfo.apartments') {
      if (value && (!/^\d+$/.test(value) || Number(value) > 100000)) throw Error('Enter a valid apartment count.');
      value = Number(value);
    }
    if (key === 'tax.address.state') value = value.toUpperCase();
    const path = key.split('.');
    const leaf = path.pop();
    const container = path.reduce((parent, part) => parent[part] ??= {}, next);
    container[leaf] = value;
  }

  if (!validProposalDate(next.date) || !validProposalDate(next.validUntil) || next.validUntil < next.date) {
    throw Error('Use valid quote dates with the expiry on or after the quote date.');
  }
  if (next.tax && addressKey(next.tax.address) !== addressKey(state.tax?.address)) {
    next.tax.lookup = null;
    delete next.tax.exemption;
    next.tax.enabled = true;
  }
  delete next.signature;
  return next;
}
