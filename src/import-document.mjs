// Wrap image pages in a PDF for the existing parser. No remote conversion service.
const max = 5 * 1024 * 1024;
function canvas(w,h) {
  const page = document.createElement('canvas');
  page.width=w;
  page.height=h;
  const ctx=page.getContext('2d');
  ctx.fillStyle='white';
  ctx.fillRect(0,0,w,h);
  ctx.fillStyle='black';
  return ctx;
}

export async function importDocument(file,text='') {
  if (file?.size>max) throw Error('Choose a file up to 5 MB.');
  if (file?.type==='application/pdf') return file;
  const pages=[];
  if (file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type))
      throw Error('Choose a PDF, JPG, PNG or WebP file.');
    const img=await createImageBitmap(file);
    try {
      const scale=Math.min(1,1800/img.width,7000/img.height);
      const width=Math.max(1,Math.round(img.width*scale)), height=Math.round(img.height*scale);
      for (let y=0;y<height;y+=2300) {
        const ctx=canvas(width,Math.min(2300,height-y));
        ctx.drawImage(img,0,-y,width,height);
        pages.push(ctx.canvas);
      }
    } finally { img.close(); }
  } else {
    if (!text.trim()) throw Error('Paste your experience first.');
    let ctx,y;
    function newPage() {
      ctx=canvas(1240,1660);
      ctx.font='24px Arial, sans-serif';
      pages.push(ctx.canvas);
      y=65;
    }
    newPage();
    for (const paragraph of text.split(/\r?\n/)) {
      let line='';
      const print=()=>{
        if (y>1590) newPage();
        ctx.fillText(line,60,y);
        line='';
        y+=34;
      };
      for (const char of paragraph) {
        if (ctx.measureText(line+char).width>1110) print();
        line+=char;
      }
      if (line) print();
    }
  }
  if (!pages.length) throw Error('Choose a clearer image.');
  const parts=[],offsets=[0];
  let length=0;
  function append(part) {
    parts.push(part);
    length+=typeof part==='string'?part.length:part.size;
  }
  function object(...body) {
    const id=offsets.length;
    offsets.push(length);
    append(id+' 0 obj\n');
    body.forEach(append);
    append('\nendobj\n');
  }
  append('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  for (const page of pages) {
    const jpeg=await new Promise(resolve=>page.toBlob(resolve,'image/jpeg',.9));
    if (!jpeg) throw Error('Could not convert the image.');
    const id=offsets.length,w=page.width,h=page.height;
    const draw='q '+w+' 0 0 '+h+' 0 0 cm /Im Do Q';
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);
    object(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`,jpeg,'\nendstream');
    object(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    if (length>max) throw Error('Try a smaller image or less text.');
  }
  const start=length;
  append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for (const offset of offsets.slice(1)) append(String(offset).padStart(10,'0')+' 00000 n \n');
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts,{type:'application/pdf'});
}
