import { useEffect, useId, useRef, useState } from 'react';
import { Girdi, Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';

export interface OkutSecenegi {
  deger: string;
  baslik: string;
  // İkinci satır (kod, lot, emir); aramada da bakılır.
  alt?: string | null;
  // Sağda kalın değer (adet).
  sag?: string | null;
  // Aynı gruptakiler bir başlık altında durur (İstasyon, Depo, Ara alan).
  grup?: string;
}

// Kodlar ASCII büyük harfle yazılır ("EKIP"); Türkçe küçültmede ı ile i eş sayılır (AramaliSecim ile aynı kural).
const kucuk = (m: string) => m.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i');
// Bu sayıdan çok seçenekte arama kutusu çıkar; az seçenekte satırlar doğrudan dokunulur.
const ARAMA_ESIGI = 6;

// 4593: Okut panelindeki seçimler terminal dilinde. Tarayıcının açılır listesi telefonda uzun, aramasız, gruplamasız ve tek satırlıydı.
// Burada seçim kutusu büyük bir düğmedir; dokununca panelin içinde gruplu, iki satırlı, gerekirse aranabilir liste açılır.
// `simge`: ince satır; etiket düğmenin içinde küçük yazar, liste çerçevesizdir.
export function OkutSecici({ etiket, bos, secenekler, deger, sec, ipucu, ilkAcik = false, simge }: {
  etiket: string; bos: string; secenekler: readonly OkutSecenegi[]; deger: string; sec: (deger: string) => void; ipucu?: string | null; ilkAcik?: boolean; simge?: SimgeAdi;
}) {
  const kimlik = useId();
  const [acik, setAcik] = useState(ilkAcik);
  const [ara, setAra] = useState('');
  // Kendiliğinden açılan listede arama odağı telefonda klavyeyi açardı.
  const [elle, setElle] = useState(false);
  // Seçim dışarıdan geldiyse (okutma) açık liste kapanır.
  const onceki = useRef(deger);
  useEffect(() => { if (deger !== onceki.current && deger !== '') { setAcik(false); setAra(''); } onceki.current = deger; }, [deger]);
  const secili = secenekler.find((s) => s.deger === deger && s.deger !== '');
  const m = kucuk(ara.trim());
  const suzulen = m === '' ? secenekler : secenekler.filter((s) => kucuk(`${s.baslik} ${s.alt ?? ''} ${s.grup ?? ''}`).includes(m));
  const gruplar: { ad: string; satirlar: OkutSecenegi[] }[] = [];
  for (const s of suzulen) {
    const ad = s.grup ?? '';
    const g = gruplar.find((x) => x.ad === ad);
    if (g) g.satirlar.push(s); else gruplar.push({ ad, satirlar: [s] });
  }
  const kapat = () => { setAcik(false); setAra(''); };
  return (
    <div className="tc-stok-tsec" data-acik={acik ? '' : undefined} data-ince={simge ? '' : undefined}>
      <span className={simge ? 'tc-gizli-etiket' : 'tc-alan-etiket'} id={`${kimlik}-e`}>{etiket}</span>
      <button type="button" className="tc-stok-tsec-dugme" data-deger={secili ? secili.deger : ''} aria-expanded={acik} aria-controls={`${kimlik}-l`}
        aria-label={`${etiket}: ${secili ? secili.baslik : bos}`} onClick={() => (acik ? kapat() : (setElle(true), setAcik(true)))}>
        {simge && <span className="tc-mty-tur"><Simge ad={simge} /></span>}
        <span>
          {simge && <small>{etiket}</small>}
          <strong>{secili ? secili.baslik : bos}</strong>
          {secili && (secili.grup || secili.alt) && <small>{[secili.grup, secili.alt].filter(Boolean).join(' · ')}</small>}
        </span>
        {secili?.sag && <b>{secili.sag}</b>}
        <Simge ad={acik ? 'up' : 'down'} />
      </button>
      {ipucu && !acik && <span className="tc-stok-not">{ipucu}</span>}
      {acik && (
        <div className="tc-stok-tsec-liste" id={`${kimlik}-l`} role="group" aria-labelledby={`${kimlik}-e`}>
          {secenekler.length > ARAMA_ESIGI && <Girdi etiket="Ara" type="search" value={ara} onChange={(o) => setAra(o.target.value)} autoFocus={elle} placeholder="Ad ya da kod yaz" />}
          {gruplar.length === 0 && <p className="tc-stok-not">Eşleşen yok.</p>}
          {gruplar.map((g) => (
            <section key={g.ad} aria-label={g.ad || etiket}>
              {g.ad && <h4 className="tc-stok-tsec-grup">{g.ad}</h4>}
              <ul>
                {g.satirlar.map((s) => (
                  <li key={s.deger}>
                    <button type="button" className="tc-stok-tsec-satir" data-deger={s.deger} aria-pressed={s.deger === deger} onClick={() => { sec(s.deger); kapat(); }}>
                      <span><strong>{s.baslik}</strong>{s.alt && <small>{s.alt}</small>}</span>
                      {s.sag && <b>{s.sag}</b>}
                      {s.deger === deger && <Simge ad="check" />}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
