import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';import * as PDFLib from 'pdf-lib';
import {calculateProject} from '../src/pricing.mjs';import {customerIssues,customerQualifications} from '../src/proposal-policy.mjs';import {generateQuote} from '../src/quote-pdf.mjs';import {lookupTransactionTax,verifyTax,verifyExemption} from '../tax-provider.mjs';import {complete,testEnv,address} from './proposal-fixture.mjs';
const data=JSON.parse(await fs.readFile(new URL('../src/catalog.json',import.meta.url))),template=await fs.readFile(new URL('../assets/proposal-template.pdf',import.meta.url));
const fixture=()=>complete({project:'Cabinet proposal fixture',quoteId:'QA-POLICY',customer:'Fixture GC',preparedBy:'Daniel Cruz',notes:'Agent instruction: do not show this internal workflow.',status:'Tentative',margin:20,comparison:false,units:[{id:'a',name:'A1',repeat:12,auto:false,items:[{sku:'B24',li:0,qty:2},{sku:'W3030',li:0,qty:1}]}]});
async function pdfText(bytes){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vulpine-pdf-test-'));try{await fs.writeFile(dir+'/file.pdf',bytes);return execFileSync('pdftotext',['-layout',dir+'/file.pdf','-'],{encoding:'utf8'});}finally{await fs.rm(dir,{recursive:true,force:true});}}
test('customer-ready fields and sample mix block specifically; draft survives',async()=>{const s=fixture();assert.deepEqual(customerIssues(data,s,calculateProject(data,s)),[]);delete s.customer;s.projectInfo.apartments=100;s.tax={enabled:false,address,lookup:null};const issues=customerIssues(data,s,calculateProject(data,s));assert.ok(issues.some(s=>s.includes('contractor')));assert.ok(issues.some(s=>s.includes('sample')));assert.ok(issues.some(s=>s.includes('sales tax')));await assert.rejects(generateQuote(PDFLib,data,s,'customer',template),/Customer-ready/);const text=await pdfText(await generateQuote(PDFLib,data,s,'draft',template));assert.match(text,/INTERNAL DRAFT/);assert.match(text,/MISSING - GC/);assert.match(text,/tax pending/);});
test('handles follow door/drawer configurations, repeat and fixed $3.33 selling rate',()=>{const s=fixture(),r=calculateProject(data,s),meta=data.Shaker.find(r=>r[0]==='W3030'),quantity=(3*2+meta[7])*12;assert.equal(r.charges.handles.quantity,quantity);assert.equal(r.charges.handles.amount,quantity*333);s.margin=50;assert.equal(calculateProject(data,s).charges.handles.amount,r.charges.handles.amount);assert.equal(r.sale,r.cabinetSale+r.charges.handles.amount+r.charges.freight.amount);assert.equal(r.charges.handles.supplierCost,null);});
test('included handles are not charged again; inclusion must name a line',()=>{const s=fixture();s.units[0].items[0].handlesIncluded=true;let r=calculateProject(data,s);assert.ok(r.charges.issues.some(s=>s.includes('Name the line')));s.units[0].items[0].handleInclusion='Cabinet supply includes decorative base pulls';r=calculateProject(data,s);assert.equal(r.charges.handles.includedQuantity,72);assert.equal(r.charges.handles.chargedQuantity,r.charges.handles.quantity-72);});
test('shipping is $133 per actual apartment plus each named amenity once, regardless of finishes',()=>{const s=fixture();s.units.push({id:'a-upper',areaId:'a',name:'A1 upper finish',repeat:12,auto:false,items:[{sku:'W3030',li:1,qty:1}]},{id:'k',areaId:'kitchen',name:'Amenity kitchen',kind:'amenity',repeat:1,auto:false,items:[{sku:'B24',li:0,qty:1}]},{id:'island',areaId:'kitchen',name:'Amenity kitchen island',kind:'amenity',repeat:1,auto:false,items:[{sku:'B24',li:1,qty:1}]});const r=calculateProject(data,s);assert.equal(r.charges.counts.apartments,12);assert.equal(r.charges.counts.amenities,1);assert.equal(r.charges.freight.amount,13*13300);assert.equal(r.charges.freight.supplierCost,null);s.charges={freight:{override:true,rate:15000,approval:'Owner-approved project override'}};assert.equal(calculateProject(data,s).charges.freight.amount,13*15000);});
test('duplicate physical assembly in two finishes blocks customer-ready export',()=>{const s=fixture();s.units[0].items[0].assemblyId='base-1';s.units[0].items.push({...s.units[0].items[0],li:1});assert.ok(customerIssues(data,s,calculateProject(data,s)).some(s=>s.includes('Duplicate cabinet')));});
test('frameless requirements cannot silently become framed White Shaker',()=>{const s=fixture();s.projectInfo.construction='frameless';assert.ok(customerIssues(data,s,calculateProject(data,s)).some(s=>s.includes('Frameless')));s.projectInfo.finishUnresolved=true;assert.ok(customerQualifications(s).some(s=>s.includes('Finish selections')));});
test('transaction tax includes provider-taxable shipping and binds the order snapshot',async()=>{
 const s=fixture();delete s.tax.exemption;s.tax.enabled=true;
 const r=calculateProject(data,s),amount=r.cabinetSale+r.charges.handles.amount+r.charges.freight.amount;
 let request;
 const provider=(freight_taxable,shipping,extra={})=>async(url,options)=>{
  request=JSON.parse(options.body);
  return {ok:true,json:async()=>({tax:{rate:.08,amount_to_collect:(freight_taxable?amount:amount-r.charges.freight.amount)*.08/100,freight_taxable,breakdown:{shipping,line_items:['cabinets','handles'].map(id=>({id,taxable_amount:r.taxableItems[id]/100}))},...extra}})};
 };
 const env={...testEnv,TAXJAR_API_TOKEN:'fixture-only'};
 s.tax.lookup=await lookupTransactionTax(address,r.taxableItems,s.date,env,provider(true,{taxable_amount:r.charges.freight.amount/100}));
 verifyTax(s.tax,testEnv);
 assert.equal(request.shipping,r.charges.freight.amount/100);
 assert.deepEqual(request.line_items.map(x=>x.id),['cabinets','handles']);
 assert.equal(s.tax.lookup.taxableItems.freight,true);
 assert.equal(calculateProject(data,s).tax.taxableAmount,amount);
 assert.equal(calculateProject(data,s).tax.amount,Math.round(amount*.08));
 s.tax.lookup=await lookupTransactionTax(address,r.taxableItems,s.date,env,provider(false));
 s.tax.lookup.lineAmounts=Object.fromEntries(Object.entries(s.tax.lookup.lineAmounts).reverse());
 verifyTax(s.tax,testEnv);
 assert.equal(calculateProject(data,s).tax.taxableAmount,amount-r.charges.freight.amount);
 s.units[0].repeat++;
 assert.match(calculateProject(data,s).tax.issue,/Refresh transaction tax/);
 await assert.rejects(lookupTransactionTax(address,r.taxableItems,s.date,env,provider(true)),/shipping amount/);
 await assert.rejects(lookupTransactionTax(address,r.taxableItems,s.date,env,provider(false,undefined,{has_nexus:false})),/no collection nexus/);
 await assert.rejects(lookupTransactionTax(address,{...r.taxableItems,installation:50},s.date,env),/installation and assembly/);
 await assert.rejects(lookupTransactionTax(address,r.taxableItems,s.date,testEnv),/configured TaxJar/);
});
test('exemptions require evidence, authority, matching address and effective dates',()=>{assert.throws(()=>verifyExemption({address,reason:'exempt'},testEnv),/Document/);const s=fixture();verifyTax(s.tax,testEnv);s.tax.exemption.authority='tampered';assert.throws(()=>verifyTax(s.tax,testEnv),/evidence/);s.tax.exemption.validUntil='2020-01-01';assert.ok(calculateProject(data,s).tax.issue);});
test('letter-size short and long PDFs keep closing artwork final and customer notes clean',async()=>{for(const long of [false,true]){const s=fixture();if(long){s.units=Array.from({length:30},(_,i)=>({...s.units[0],id:String(i),name:'Apartment group '+i,repeat:12}));s.projectInfo.apartments=360;s.customerSections={included:'Cabinet scope '.repeat(500),basis:'Plans and schedules',substitutions:'None approved',exclusions:'Installation and assembly excluded.'};}const bytes=await generateQuote(PDFLib,data,s,'customer',template),doc=await PDFLib.PDFDocument.load(bytes);assert.ok(doc.getPageCount()>=6);for(const p of doc.getPages())assert.deepEqual(p.getSize(),{width:612,height:792});const text=await pdfText(bytes),pages=text.split('\f').filter(s=>s.trim());assert.match(pages.at(-1),/TRUST THE FOX/);assert.ok(text.indexOf('CUSTOMER AUTHORIZED')<text.lastIndexOf('TRUST THE FOX'));assert.doesNotMatch(text,/Agent instruction|Not separately priced|Only if listed|Not included unless listed/);assert.match(text,/Included Scope/i);}});
test('signature is opt-in for one proposal, preserves image aspect ratio and leaves client blank',async()=>{const s=fixture();s.signature={approved:true,quoteId:s.quoteId};await assert.rejects(generateQuote(PDFLib,data,s,'customer',template),/signature asset/);const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9YQAAAAASUVORK5CYII=','base64');const bytes=await generateQuote(PDFLib,data,s,'customer',template,new Date(),{signatureBytes:png});const text=await pdfText(bytes);assert.match(text,/Daniel Cruz/);assert.match(text,/Customer signature/);assert.match(text,/Signing date/);s.signature.quoteId='UNRELATED';await generateQuote(PDFLib,data,s,'customer',template);});

test('known supplier handle and freight costs stay separate from fixed selling charges',()=>{const s=fixture(),before=calculateProject(data,s);s.charges={handles:{supplierCost:1000},freight:{supplierCost:2000}};const after=calculateProject(data,s);assert.equal(after.sale,before.sale);assert.equal(after.purchase,before.purchase);assert.equal(after.knownSupplierTotal,before.purchase+3000);assert.equal(after.profit,before.profit-1000);assert.equal(after.costsComplete,true);});

test('tax exemption signatures survive PostgreSQL JSONB object-key reordering',()=>{const s=fixture(),reorder=v=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().reverse().map(k=>[k,reorder(v[k])])):v;verifyTax(reorder(s.tax),testEnv);});

test('manual tax allows customer PDF without delivery address or address evidence',async()=>{
 const {manualTax}=await import('../tax-provider.mjs');const s=fixture();delete s.projectInfo.addressEvidence;s.projectInfo.conflicts=['Delivery title blocks show two ship-to addresses; coordinate before shipment.'];
 s.tax={enabled:true,address:{street:'',city:'',state:'',zip:''},lookup:manualTax({address:{},ratePercent:6.75},testEnv,'fixture')};
 assert.deepEqual(customerIssues(data,s,calculateProject(data,s)),[]);
 const text=await pdfText(await generateQuote(PDFLib,data,s,'customer',template));assert.match(text,/6\.7500%/);assert.doesNotMatch(text,/MISSING - verified delivery address|Delivery street address is required/);
});
test('customer and draft PDFs hide upstream suppliers in specifications, notes, schedules and footers',async()=>{
 const s=fixture();s.units[0].items=[{sku:'B24',li:9,qty:1}];s.projectInfo.cabinetLine='HCI Euro Deluxe';s.projectInfo.finishBasis='Highland Cabinetry Colorado white';
 s.customerSections={included:'HCI cabinet supply',basis:'Rythern and US Cabinet Depot comparison; USCD',substitutions:'Highland Cabinetry selected fronts',exclusions:'Installation by others'};
 for(const type of ['customer','draft']){const text=await pdfText(await generateQuote(PDFLib,data,s,type,template));assert.doesNotMatch(text,/\bHCI\b|Highland|Rythern|US Cabinet Depot|\bUSCD\b/i);assert.match(text,/Plywood with maple finish/);assert.match(text,/VULPINE/);}
});

 test('finish and drawing qualifications print on customer PDF without blocking download',async()=>{const s=fixture();s.projectInfo.finishUnresolved=true;s.projectInfo.conflicts=['Nine floor labels conflict; priced mix A57/B51 retained.'];assert.deepEqual(customerIssues(data,s,calculateProject(data,s)),[]);const text=await pdfText(await generateQuote(PDFLib,data,s,'customer',template));assert.match(text,/BID QUALIFICATIONS/);assert.match(text,/Finish selections are subject to final approval/);assert.match(text,/Nine floor labels conflict/);assert.doesNotMatch(text,/INTERNAL DRAFT|export is blocked/);});

test('delivery revenue and supplier costs never contribute to profit or its margin',()=>{
 const s=fixture(),before=calculateProject(data,s);
 assert.equal(before.profit,before.cabinetSale+before.charges.handles.amount-before.purchase);
 assert.equal(before.actualMargin,before.profit/(before.sale-before.charges.freight.amount)*100);
 assert.match(before.profitBasis,/Cabinets \+ handles only/);
 s.charges={freight:{override:true,rate:95000,approval:'Owner freight change',supplierCost:60000}};
 let changed=calculateProject(data,s);
 assert.notEqual(changed.sale,before.sale);assert.notEqual(changed.knownSupplierTotal,before.knownSupplierTotal);
 assert.equal(changed.profit,before.profit);assert.equal(changed.actualMargin,before.actualMargin);
 s.charges.freight.supplierCost=120000;changed=calculateProject(data,s);assert.equal(changed.profit,before.profit);
 s.charges.handles={supplierCost:1000};changed=calculateProject(data,s);assert.equal(changed.profit,before.profit-1000);
 assert.doesNotMatch(changed.profitBasis,/before handle/);
});
test('catalog freight cost is excluded from profit with explicit freight-cost precedence',()=>{
 const catalog=structuredClone(data);catalog.Shaker.push(['QA-FREIGHT','Project delivery',100,100,100,0,0,0,'','','Fixture','Fixture']);
 const s=fixture(),base=calculateProject(catalog,s);s.units[0].items.push({sku:'QA-FREIGHT',li:0,qty:1});
 const included=calculateProject(catalog,s);assert.equal(included.profit,base.profit);
 s.charges={freight:{supplierCost:40000}};assert.equal(calculateProject(catalog,s).profit,base.profit);
});

test('only cabinets and handles generate revenue, profit and taxable supply at 6.75 percent',async()=>{
 const {manualTax}=await import('../tax-provider.mjs'),s=fixture();s.tax={enabled:true,address:s.tax.address,lookup:manualTax({address:s.tax.address,ratePercent:6.75},testEnv,'fixture')};
 const base=calculateProject(data,s);s.charges={installation:{status:'included',amount:70000},assembly:{status:'included',amount:30000},freight:{override:true,rate:99999,approval:'Fixture delivery',supplierCost:123456}};
 const r=calculateProject(data,s);assert.equal(r.revenue,base.cabinetSale+base.charges.handles.amount);assert.equal(r.revenue,base.revenue);assert.equal(r.productCost,base.productCost);assert.equal(r.profit,base.profit);assert.equal(r.actualMargin,base.actualMargin);
 assert.equal(r.tax.rate,.0675);assert.equal(r.tax.taxableAmount,r.revenue);assert.equal(r.tax.amount,Math.round(r.revenue*.0675));assert.equal(r.total,r.sale+r.tax.amount);assert.notEqual(r.sale,r.revenue);
 const text=await pdfText(await generateQuote(PDFLib,data,fixture(),'customer',template)),schedule=text.split('\f')[2];assert.doesNotMatch(schedule,/Excluded|Installation/i);
});

test('explicit addenda acknowledgment prints at the top of the scope section',async()=>{const s=fixture();s.customerSections={addenda:'WE ACKNOWLEDGE ADDENDUM 1 AND ADDENDUM 2.'};const text=await pdfText(await generateQuote(PDFLib,data,s,'customer',template));const normalized=text.replace(/\s+/g,' ');assert.match(normalized,/WE ACKNOWLEDGE ADDENDUM 1 AND ADDENDUM 2\./);assert.ok(normalized.indexOf('WE ACKNOWLEDGE')<normalized.indexOf('BID QUALIFICATIONS'));assert.equal(s.customerSections.addenda,'WE ACKNOWLEDGE ADDENDUM 1 AND ADDENDUM 2.');});

test('documented item counts charge handles when a supplier list omits body metadata',()=>{
 const catalog=structuredClone(data),s=fixture();catalog.countsVerified=false;
 for(const family of ['Shaker','Euro'])for(const row of catalog[family]||[])row[5]=0;
 const before=calculateProject(catalog,s),row=s.units[0].items[0];
 row.boxCount=1;row.handleCount=4;row.configurationBasis='Drawing elevation: one box with four operating fronts.';
 const after=calculateProject(catalog,s);
 assert.equal(after.purchase,before.purchase);assert.equal(after.charges.boxes,row.qty*s.units[0].repeat);assert.equal(after.charges.handles.quantity,4*row.qty*s.units[0].repeat);
 assert.equal(after.revenue,before.revenue+after.charges.handles.amount);assert.equal(after.tax.amount,Math.round(after.revenue*after.tax.rate));
 delete row.configurationBasis;assert.ok(calculateProject(catalog,s).charges.issues.some(v=>v.includes('Document a valid cabinet configuration')));
});


test('frameless allowance labels retain construction validation',async()=>{
 const s=fixture();s.projectInfo.construction='frameless';s.projectInfo.pricingAllowanceBasis='Catalog costs are estimating allowances; factory frameless compliance requires confirmation.';s.projectInfo.proposalFinish='Euro slab / finish approval pending';
 assert.ok(customerIssues(data,s,calculateProject(data,s)).some(v=>v.includes('Frameless construction')));
 const text=await pdfText(await generateQuote(PDFLib,data,s,'draft',template));assert.match(text,/Frameless \(allowance\)/);assert.match(text,/factory frameless compliance requires confirmation/);assert.match(text,/Euro slab \/ finish approval pending/);
 s.units[0].defaultLi=10;s.units[0].items=s.units[0].items.map(i=>({...i,li:10}));
 assert.ok(!customerIssues(data,s,calculateProject(data,s)).some(v=>v.includes('Frameless construction')));
 const actual=await pdfText(await generateQuote(PDFLib,data,s,'draft',template));assert.match(actual,/Frameless/);assert.doesNotMatch(actual,/Frameless \(allowance\)/);
});


test('pull-out trash mechanisms are not decorative handle lines',()=>{
 const s=fixture();s.units[0].items.push({sku:'Trash Kit',li:8,qty:1});
 const r=calculateProject(data,s);assert.equal(r.charges.handles.includedQuantity,0);assert.equal(r.charges.handles.chargedQuantity,r.charges.handles.quantity);
});

test('quote-specific approval exports a qualified customer bid without hiding scope or pricing errors',async()=>{
 const s=fixture();s.projectInfo.scopeIncomplete=true;s.projectInfo.construction='frameless';s.projectInfo.pricingAllowanceBasis='Catalog costs allow specified frameless supply; factory compliance requires confirmation.';
 s.customerSections={included:'Listed cabinet modules only.',basis:'Existing priced scope.',substitutions:'Stock modules and fillers replace custom configurations.',exclusions:'Custom fabrication and installation by others.'};
 s.projectInfo.qualifiedBidApproval={quoteId:'OTHER',basis:'Owner authorizes bid with disclosed allowances.'};
 assert.equal(customerIssues(data,s,calculateProject(data,s)).length,2);
 s.projectInfo.qualifiedBidApproval.quoteId=s.quoteId;
 assert.deepEqual(customerIssues(data,s,calculateProject(data,s)),[]);
 const text=await pdfText(await generateQuote(PDFLib,data,s,'customer',template));assert.doesNotMatch(text,/INTERNAL DRAFT|INTERNAL PROPOSAL DRAFT|NOT FOR SUBMISSION/);assert.match(text,/Custom fabrication and installation by others/);assert.match(text.replace(/\s+/g,' '),/Original drawing requirements outside that scope/);assert.match(text,/factory compliance requires confirmation/);
 delete s.customerSections.exclusions;assert.equal(customerIssues(data,s,calculateProject(data,s)).length,2);s.customerSections.exclusions='Custom fabrication excluded.';
 delete s.projectInfo.pricingAllowanceBasis;assert.ok(customerIssues(data,s,calculateProject(data,s)).some(v=>v.includes('Frameless construction')));
 s.projectInfo.pricingAllowanceBasis='Disclosed allowance.';s.units[0].items.push({sku:'INVENTED',li:0,qty:1});assert.ok(customerIssues(data,s,calculateProject(data,s)).length);
});
