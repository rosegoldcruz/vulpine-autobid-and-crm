import {calculateProject,money,linesFor,lookup} from './pricing.mjs';
import {customerIssues,customerNotes,customerQualifications,proposalFinish,PROPOSAL_SPECIFICATIONS} from './proposal-policy.mjs';
import {customerText} from './customer-text.mjs';
import {addProposalForm,validProposalDate} from './proposal-form.mjs';
const safe=s=>String(s??'').replace(/[“”″]/g,'"').replace(/[‘’]/g,"'").replace(/[–—]/g,'-').replace(/×/g,'x').replace(/[^\x20-\x7e\n]/g,'?');
export async function generateProposal(PDFLib,data,state,type,templateBytes,options={}){
 const {PDFDocument,StandardFonts,rgb}=PDFLib,result=calculateProject(data,state),missing=customerIssues(data,state,result),customer=type==='customer'||type==='draft';
 if(type==='customer'&&(!validProposalDate(state.date)||!validProposalDate(state.validUntil)||state.validUntil<state.date))missing.push('Set valid proposal dates.');
 if(type==='customer'&&missing.length)throw Object.assign(Error('Customer-ready export blocked:\n'+missing.join('\n')),{status:422});
 if(result.issues.length)throw Object.assign(Error(result.issues.join('\n')),{status:422});
 const doc=await PDFDocument.create(),source=await PDFDocument.load(templateBytes||await(await fetch('./proposal-template.pdf')).arrayBuffer());
 const font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),serif=await doc.embedFont(StandardFonts.TimesRoman),gold=rgb(.67,.49,.23),ink=rgb(.13,.14,.13),muted=rgb(.38,.39,.38),paper=rgb(.98,.975,.96),lineColor=rgb(.82,.8,.75);
 const W=612,H=792,L=35,R=577;
 const visible=value=>safe(customer?customerText(value,data):value);
 const draw=(p,value,x,y,size=9,strong=false,color=ink)=>p.drawText(visible(value),{x,y,size,font:strong?bold:font,color});
 const wrap=(value,width,size=9,strong=false)=>{const f=strong?bold:font,out=[];for(const para of visible(value).split('\n')){let row='';for(let word of para.split(/\s+/)){while(f.widthOfTextAtSize(word,size)>width){let n=1;while(n<word.length&&f.widthOfTextAtSize(word.slice(0,n+1),size)<=width)n++;if(row){out.push(row);row='';}out.push(word.slice(0,n));word=word.slice(n);}const next=row?row+' '+word:word;if(f.widthOfTextAtSize(next,size)>width&&row){out.push(row);row=word;}else row=next;}out.push(row);}return out;};
 // Map the complete original artwork to Letter, avoiding unprinted side bands.
 const embeddedArtwork=await Promise.all(source.getPages().map(original=>{const box=original.getMediaBox();return doc.embedPage(original,{left:box.x,bottom:box.y,right:box.x+box.width,top:box.y+box.height});}));
 const artwork=index=>{const p=doc.addPage([W,H]);p.drawPage(embeddedArtwork[index],{x:0,y:0,width:W,height:H});return p;};
 // Embed only the frame so unused form labels do not remain as hidden PDF text.
 const frameBox=source.getPage(2).getMediaBox(),frame=await Promise.all([[0,0,20,H],[W-20,0,20,H],[20,0,W-40,40],[20,770,W-40,22]].map(async([x,y,w,h])=>({x,y,w,h,page:await doc.embedPage(source.getPage(2),{left:frameBox.x+x/W*frameBox.width,bottom:frameBox.y+y/H*frameBox.height,right:frameBox.x+(x+w)/W*frameBox.width,top:frameBox.y+(y+h)/H*frameBox.height})})));
 const branded=title=>{const p=doc.addPage([W,H]);p.drawRectangle({x:0,y:0,width:W,height:H,color:paper});
  for(const part of frame)p.drawPage(part.page,{x:part.x,y:part.y,width:part.w,height:part.h});
  p.drawRectangle({x:28,y:747,width:W-56,height:25,color:ink});draw(p,'VULPINE',W-80,756,9,true,gold);
  draw(p,'CABINET SUPPLY PROPOSAL',37,756,9,true,rgb(1,1,1));
  draw(p,title,L,710,18,true);p.drawLine({start:{x:L,y:696},end:{x:R,y:696},color:gold,thickness:1});
  draw(p,state.quoteId,L,52,8,true,muted);draw(p,state.date+' | Valid until '+state.validUntil,L,25,8,false,muted);return p;};
 const cover=artwork(0),coverBox=source.getPage(0).getMediaBox(),sx=W/coverBox.width,sy=H/coverBox.height;
 const coverText=(value,x,top,size)=>cover.drawText(visible(value),{x:x*sx,y:(850.079956-top-coverBox.y)*sy,size:size*sy,font:serif,color:ink});
 coverText(state.preparedBy||'Daniel Cruz',34,567,27);coverText(state.validUntil,34,649,17);draw(cover,state.date,501,704,8);
 const approach=artwork(1);draw(approach,state.date,501,704,8);
 if(type==='draft'){const banner=p=>{p.drawRectangle({x:L,y:41,width:R-L,height:22,color:paper});draw(p,'INTERNAL DRAFT - INCOMPLETE / NOT FOR CUSTOMER SUBMISSION',L+6,48,9,true,gold);};banner(cover);banner(approach);}
 const charges=result.charges,active=result.units.filter(u=>u.repeat>0);
 // Fill the approved schedule using the same full-canvas Letter mapping.
 if(customer)for(let offset=0;offset<active.length;offset+=20){
  const original=source.getPage(2),box=original.getMediaBox(),scaleX=W/box.width,scaleY=H/box.height,p=artwork(2);
  const cell=(value,x,top,width=100,size=8,strong=false,color=ink)=>{let v=visible(value),actual=size,f=strong?bold:font;while(f.widthOfTextAtSize(v,actual)>width&&actual>5.5)actual-=.25;if(f.widthOfTextAtSize(v,actual)>width){while(v&&f.widthOfTextAtSize(v+'...',actual)>width)v=v.slice(0,-1);v+='...';}draw(p,v,(x-box.x)*scaleX,(850.079956-top-box.y)*scaleY,actual*Math.min(scaleX,scaleY),strong,color);};
  cell(state.project+' / '+(state.customer||'GC PENDING'),108,70,201,8,true);cell(state.projectInfo?.cabinetLine||'Line pending',422,70,144,8);
  active.slice(offset,offset+20).forEach((u,i)=>{const top=125+i*18.8;cell(state.projectInfo?.pricingAllowanceBasis&&state.projectInfo?.construction==='frameless'&&u.entries.some(r=>!/frameless|euro/i.test(data.families?.[r.li]||linesFor(data)[r.li]?.[1]))?'Frameless (allowance)':[...new Set(u.entries.map(r=>data.families?.[r.li]||(r.li<8?'Framed':'Frameless')))].join('/'),30,top,93,7,true);cell(u.name,134,top,107,7,true);cell(u.repeat,254,top,31,8);cell(money(u.sale),292,top,66,8);cell(money(u.sale*u.repeat),368,top,68,8);cell(u.entries.reduce((s,r)=>s+(r.boxCount??lookup(data,r.li,r.sku)?.[5]??0)*r.qty*u.repeat,0),449,top,49,8);cell(u.entries.reduce((s,r)=>s+(r.handleCount??lookup(data,r.li,r.sku)?.[7]??0)*r.qty*u.repeat,0),510,top,54,8);});
  cell(money(result.cabinetSale),368,506,70,9,true,rgb(1,1,1));cell(charges?.boxes,449,506,49,8,true,rgb(1,1,1));cell(charges?.handles.quantity,510,506,54,8,true,rgb(1,1,1));
  [money(result.cabinetSale),money(charges?.handles.amount||0),result.tax.amount===null||!state.tax?.enabled&&!state.tax?.exemption?'Pending verification':money(result.tax.amount),money(charges?.freight.amount||0),'',result.total===null?'Subtotal '+money(result.sale):money(result.total)].forEach((v,i)=>cell(v,201,562+i*18.5,83,7,i===5));
  [charges?charges.counts.apartments+' apts + '+charges.counts.amenities+' areas':result.count,charges?.counts.groups,charges?.boxes,charges?.handles.quantity,'',type==='draft'?'Internal draft':'Cabinet supply'].forEach((v,i)=>cell(v,438,562+i*18.5,126,8,i===5));
  // Exact owner-supplied page-three wording; only door style / finish varies.
  PROPOSAL_SPECIFICATIONS.forEach((value,i)=>cell(value,213.33,701+i*13.846426,348,7));
  p.drawRectangle({x:210*scaleX,y:(850.079956-789-box.y)*scaleY,width:358*scaleX,height:13*scaleY,color:rgb(1,1,1)});
  cell(state.projectInfo?.proposalFinish||proposalFinish(data,active),213.33,785,348,7);
  if(result.total===null){p.drawRectangle({x:(34-box.x)*scaleX,y:(850.079956-661-box.y)*scaleY,width:164*scaleX,height:18*scaleY,color:rgb(.94,.925,.89)});cell('SUBTOTAL BEFORE TAX',36,654,160,8,true);}
  cell(state.quoteId+' | '+(type==='draft'?'INTERNAL DRAFT - NOT FOR SUBMISSION':'PREPARED PROPOSAL')+' | '+state.date,29,804,536,8);
 }

 let page,y;
 const next=title=>{page=branded(title);y=680;};
 const room=h=>{if(y-h<65)next('CONTINUED');};
 const text=(value,size=9,strong=false)=>{for(const line of wrap(value,R-L,size,strong)){room(size+5);draw(page,line,L,y,size,strong);y-=size+5;}y-=5;};
 const heading=title=>{room(42);page.drawRectangle({x:L,y:y-7,width:R-L,height:22,color:ink});draw(page,title,L+9,y,10,true,rgb(1,1,1));y-=30;};
 const pair=(label,value,strong=false)=>{const a=wrap(label,330,9,strong),b=wrap(value,180,9,strong),height=Math.max(a.length,b.length)*14+9;room(height);a.forEach((line,i)=>draw(page,line,L,y-i*14,9,strong));b.forEach((line,i)=>draw(page,line,R-180,y-i*14,9,strong));y-=height;};
 next(type==='draft'?'INTERNAL PROPOSAL DRAFT':type==='customer'?'CABINET PROPOSAL':'INTERNAL COSTING / PURCHASE');
 heading('PROJECT INFORMATION');
 pair('Project',state.project||'MISSING - project name');pair('General contractor / customer',state.customer||'MISSING - GC/company');
 if(state.projectInfo?.contact||state.email)pair('Project contact',[state.projectInfo?.contact,state.email].filter(Boolean).join(' | '));
 const delivery=state.tax?.address?Object.values(state.tax.address).filter(Boolean).join(', '):'';
 if(delivery)pair('Project location',delivery);
 pair('Cabinet line',state.projectInfo?.cabinetLine||'MISSING - cabinet line');
 text('Finish basis: '+(state.projectInfo?.finishBasis||[...new Set(active.flatMap(u=>u.entries.map(r=>r.line)))].join(', ')));
 if(charges){pair('Apartments / named amenity areas',charges.counts.apartments+' apartments / '+charges.counts.amenities+' areas');pair('Apartment type groups / cabinet boxes',charges.counts.groups+' groups / '+charges.boxes+' boxes');pair('Accessories / decorative handles',charges.accessories+' accessories / '+charges.handles.quantity+' handles');}
 if(state.projectInfo?.pricingAllowanceBasis)text('Pricing allowance qualification: '+state.projectInfo.pricingAllowanceBasis);
 heading('PRICE SUMMARY');
 pair('Cabinet and material supply',money(customer?result.cabinetSale:result.purchase));
 if(charges&&type!=='purchase'){
  pair('Decorative handles: '+charges.handles.chargedQuantity+' x '+money(charges.handles.rate),money(charges.handles.amount));
  if(charges.handles.includedQuantity)text(charges.handles.includedQuantity+' handles included within cabinet/material lines; charged once.');
  pair('Shipping: '+charges.freight.quantity+' units/areas x '+money(charges.freight.rate),money(charges.freight.amount));
  if(charges.freight.approval)text('Freight override: '+charges.freight.approval);
  for(const [label,item]of [['Installation',charges.installation],['Assembly',charges.assembly]])pair(label,item.status==='excluded'?'Excluded':money(item.amount)+' - priced and included');
 }
 if(type!=='purchase'){
  pair('Selling subtotal before tax',money(result.sale),true);
  pair('Taxable amount',result.tax.taxableAmount==null?'PENDING - verification required':money(result.tax.taxableAmount));
  pair('Sales tax rate',result.tax.exemption?'Exempt - documented':result.tax.rate==null||!state.tax?.enabled?'PENDING - verification required':(result.tax.rate*100).toFixed(4)+'%');
  pair('Sales tax',result.tax.amount==null||(!state.tax?.enabled&&!state.tax?.exemption)?'PENDING - verification required':money(result.tax.amount));
  pair(type==='draft'?'Priced scope subtotal (tax pending if unresolved)':'GRAND TOTAL',result.total==null||(!state.tax?.enabled&&!state.tax?.exemption)?money(result.sale)+' + tax pending':money(result.total),true);
  if(state.tax?.lookup)text('Tax source: '+state.tax.lookup.provider+' | Quote date: '+(state.tax.lookup.applicableDate||state.date)+' | Verified: '+state.tax.lookup.retrievedAt);
  if(state.tax?.exemption)text('Tax exemption: '+state.tax.exemption.reason+' | Authority: '+state.tax.exemption.authority+' | Evidence: '+state.tax.exemption.document);
 }
 if(!customer){heading('SUPPLIER COSTS');pair('Cabinets/materials cost',money(result.purchase));if(charges){pair('Handle supplier cost',charges.handles.supplierCost==null?'Unverified - separate from selling charge':money(charges.handles.supplierCost));pair('Actual freight supplier cost',charges.freight.supplierCost==null?'Unverified - separate from selling charge':money(charges.freight.supplierCost));}if(type==='internal')pair('Cabinet/material margin',state.margin+'%');}
 if(type==='draft'&&missing.length){room(45+missing.reduce((sum,value)=>sum+wrap(value,R-L).length*14+5,0));heading('REQUIRED BEFORE CUSTOMER-READY EXPORT');missing.forEach(value=>text(value));}
 next('UNIT TYPE / AREA SCHEDULE');
 text('Each schedule is extended by its actual quantity. Cabinet amounts below exclude separately priced handles and freight.');
 for(const u of active){
  heading(u.name+' | '+(u.areas?.length?u.areas.length+' named areas / 1 combined schedule':u.repeat+' '+(u.kind==='amenity'?'named area':'apartments')));
  pair('Cabinet supply per '+(u.kind==='amenity'?'area':'apartment'),money(type==='purchase'?u.purchase:u.sale));pair('Extended cabinet supply x '+u.repeat,money((type==='purchase'?u.purchase:u.sale)*u.repeat),true);
  const counts=u.entries.reduce((r,item)=>{const m=lookup(data,item.li,item.sku);r.boxes+=(item.boxCount??m?.[5]??0)*item.qty*u.repeat;r.handles+=(item.handleCount??m?.[7]??0)*item.qty*u.repeat;return r;},{boxes:0,handles:0});
  if(u.areas?.length)text('Named areas: '+u.areas.join(', ')+'. Island included within its kitchen.');
  text(counts.boxes+' cabinet boxes | '+counts.handles+' decorative handles | '+[...new Set(u.entries.map(i=>i.line))].join(', '));
  if(!customer)for(const row of u.entries)pair(row.sku+' | '+row.line+' | '+row.qty+' x '+u.repeat+' = '+row.qty*u.repeat,money((type==='purchase'?row.purchase:row.sale)*row.qty*u.repeat));
 }
 next('SCOPE & PRICING BASIS');
 const addenda=state.customerSections?.addenda?.trim();
 if(addenda){
  const lines=wrap(addenda,R-L-24,22,true);
  for(let offset=0;offset<lines.length;offset+=18){
   const group=lines.slice(offset,offset+18),height=group.length*28+24;
   room(height+16);
   page.drawRectangle({x:L,y:y-height+9,width:R-L,height,color:rgb(1,.73,.2)});
   group.forEach((value,index)=>draw(page,value,L+12,y-20-index*28,22,true));
   y-=height+16;
  }
 }
 const qualifications=customerQualifications(state);
 if(qualifications.length){heading('BID QUALIFICATIONS');qualifications.forEach(value=>text(value));}
 for(const [title,value]of Object.entries(customerNotes(state))){heading(title.toUpperCase());text(value);}
 if(state.projectInfo?.mixEvidence){heading('PROJECT QUANTITY BASIS');text(state.projectInfo.mixEvidence);}
 next('PREPARED PROPOSAL / ACCEPTANCE');
 text(state.project||'Project name pending',13,true);text(state.customer||'General contractor/company pending');
 heading('VULPINE REPRESENTATIVE');
 if(type==='customer'&&state.signature?.approved&&state.signature.quoteId===state.quoteId&&state.preparedBy==='Daniel Cruz'){
  if(!options.signatureBytes)throw Object.assign(Error('Approved Daniel Cruz signature asset is unavailable.'),{status:422});
  const signature=await doc.embedPng(options.signatureBytes),dimensions=signature.scaleToFit(205,83);room(145);page.drawImage(signature,{x:L,y:y-dimensions.height,width:dimensions.width,height:dimensions.height});y-=dimensions.height+17;
 }else{room(80);y-=55;page.drawLine({start:{x:L,y},end:{x:L+240,y},color:lineColor,thickness:.6});y-=17;}
 text(state.preparedBy||'Daniel Cruz',11,true);text('VULPINE',10,true);
 text('Prepared proposal. Customer acceptance and signing date are not completed.');
 heading('CUSTOMER AUTHORIZED REPRESENTATIVE');
 for(const label of ['Customer signature','Printed name / title','Signing date']){room(66);y-=40;page.drawLine({start:{x:L,y},end:{x:R,y},color:lineColor,thickness:.6});draw(page,label,L,y-14,8,false,muted);y-=28;}
 if(type==='draft')await addProposalForm(PDFLib,doc,state,data);
 await artwork(3);
 const pages=doc.getPages();pages.forEach((p,i)=>{if(i>1&&i<pages.length-1){draw(p,(type==='draft'?'INTERNAL DRAFT | ':'')+state.quoteId+' | '+(i+1)+' / '+pages.length,350,25,8,false,muted);}});
 doc.setTitle((type==='draft'?'Internal revised draft':'Cabinet proposal')+' - '+state.project);doc.setAuthor(state.preparedBy||'Vulpine LLC');doc.setSubject('VULPINE proposal | '+state.quoteId+' | Closing artwork is final page');
 return doc.save();
}
