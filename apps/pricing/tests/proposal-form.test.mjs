import test from 'node:test';
import assert from 'node:assert/strict';
import PDFLib from 'pdf-lib';
import {createProposalForm,readProposalForm} from '../src/proposal-form.mjs';
import {newQuote} from '../src/new-quote.mjs';

const prefix = 'vulpine-proposal-v1.';
const state = () => {
 const quote = newQuote(new Date(2026, 11, 13));
 quote.project = 'Worksheet test';
 quote.preparedBy = 'Custom Preparer';
 quote.tax.address = {street:'1 Test Street',city:'Phoenix',state:'AZ',zip:'85001'};
 quote.tax.lookup = {rate:.07};
 return quote;
};

test('fillable PDF imports editable data and leaves calculated inputs and tax evidence under app control',async()=>{
 const original = state();
 const bytes = await createProposalForm(PDFLib,original);
 const doc = await PDFLib.PDFDocument.load(bytes);
 const form = doc.getForm();
 assert(form.getTextField(prefix+'reference').isReadOnly());
 assert(!form.getFieldMaybe(prefix+'tax_amount'));
 assert.equal(form.getTextField(prefix+'preparedBy').getText(),'Custom Preparer');
 form.getTextField(prefix+'projectInfo_contact').setText('Edited contact');
 form.getTextField(prefix+'customerSections_included').setText('Line one\nLine two');
 form.getTextField(prefix+'date').setText('2026-12-14');
 form.getTextField(prefix+'tax_address_zip').setText('85002');
 const next = await readProposalForm(PDFLib,await doc.save(),original);
 assert.equal(next.projectInfo.contact,'Edited contact');
 assert.equal(next.customerSections.included,'Line one\nLine two');
 assert.equal(next.date,'2026-12-14');
 assert.equal(next.tax.address.zip,'85002');
 assert.equal(next.tax.lookup,null);
 assert.deepEqual(next.units,original.units);
 assert.equal(original.tax.lookup.rate,.07);
 await assert.rejects(readProposalForm(PDFLib,bytes,state()),/open quote/);
 form.getTextField(prefix+'validUntil').setText('2026-02-31');
 await assert.rejects(readProposalForm(PDFLib,await doc.save(),original),/valid quote dates/);
});
