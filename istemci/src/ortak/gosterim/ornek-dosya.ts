// Gösterimde eklenen dosyanın içi: açılabilen, boş bir teknik resim ya da 3B model. Kodda üretilir, sunucuya gitmez.
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 420 297]>>endobj
trailer<</Root 1 0 R>>
%%EOF
`;
const STEP = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('','',(''),(''),'','','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));
ENDSEC;
DATA;
ENDSEC;
END-ISO-10303-21;
`;

export const ornekDosya = (ad: string): { icerik: string; tur: string } =>
  (ad.endsWith('.pdf') ? { icerik: PDF, tur: 'application/pdf' } : { icerik: STEP, tur: 'model/step' });
