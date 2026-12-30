import { useState } from 'react';
import { ADIM_NOTU_EN_COK, ATLAMA_METNI, TOPLU_EK_ONAY_ESIGI } from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import type { ElleYazilanStatu, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, Girdi, IsaretKutusu, Secim } from '../../ortak/arayuz/index.ts';
import { ELLE_YAZILIR, STATU } from './adim-durumu.ts';
import { MADDELER, adimSayisi, bul, elleSayisi, opKalemleri, opSutunlari, secimiSay, yazilacaklar } from './adim-matrisi.ts';
import { EYLEM_ADI, MaddeOnayi, MaddeSonSeridi, maddeAdi } from './TekMadde.tsx';
import type { Plan, SonYazim, TopluDurum } from './toplu-durum.ts';
import './adim-matrisi.css';
import './toplu-serit.css';

const adlandir = (t: TopluDurum) => (anahtar: string): string => { const k = bul(t.gorunen, anahtar); return k === null ? anahtar : `${k.emir.emirNo} OP ${String(k.adim.opNo)}`; };

// Emir listesinde "Toplu durum yaz" açıkken tablonun üstünde durur: neyin seçili olduğu, ne yazılacağı, sayımlı onay ve son yazım.
export function TopluSerit({ t, kapat }: { t: TopluDurum; kapat: () => void }) {
  const [statu, statuYaz] = useState<ElleYazilanStatu | ''>('');
  const [not, notYaz] = useState('');
  const sayi = t.secili.size;
  const onayda = t.plan !== null || t.hazirlik.plan !== null;
  return (
    <div className="tc-am-seritlar">
      {!onayda && (
        <div className="tc-am-serit tc-ts" data-madde={t.madde === null ? undefined : ''} data-bos={sayi === 0 && t.madde === null ? '' : undefined} role="region" aria-label="Toplu durum yazma">
          <div className="tc-ts-satir">
            <span className="tc-am-sayi-etiket" role="status">{sayi} adım seçili</span>
            <Dugme simge="check" disabled={t.uyanlar.length === 0} onClick={() => { t.yalnizSec(t.uyanlar); }}>Tümünü seç ({t.uyanlar.length})</Dugme>
            {sayi > 0 && <Dugme simge="x" onClick={t.temizle}>Seçimi temizle</Dugme>}
            <Secim etiket="Operasyonu seç" bosSecenek="OP seç" data-yazi-degil="" value="" onChange={(o) => { if (o.target.value !== '') t.secimiDegistir(opKalemleri(t.gorunen, Number(o.target.value))); }}
              secenekler={opSutunlari(t.gorunen).map((x) => ({ deger: String(x.opNo), baslik: `OP ${String(x.opNo)} ${x.ad} (${String(opKalemleri(t.gorunen, x.opNo).length)})` }))} />
            <span className="tc-emir-not">{t.gorunen.length} emir, {adimSayisi(t.gorunen)} adım, {elleSayisi(t.gorunen)} elle</span>
            <Dugme className="tc-ts-kapat" simge="x" onClick={kapat}>Bitti</Dugme>
          </div>
          <div className="tc-ts-satir">
            <Secim etiket="Ne yazılacak" data-yazi-degil="" value={t.madde ?? ''} onChange={(o) => { t.maddeSec(o.target.value === '' ? null : o.target.value as HazirlikMaddesi); }}
              secenekler={[{ deger: '', baslik: 'Durum' }, ...MADDELER.map((m) => ({ deger: m, baslik: `Hazırlık: ${maddeAdi(m)}` }))]} />
            {t.madde === null ? (
              <>
                <Secim etiket="Elle durum" bosSecenek="Durum seç" value={statu} onChange={(o) => { statuYaz(o.target.value as ElleYazilanStatu | ''); }}
                  secenekler={ELLE_YAZILIR.map((x) => ({ deger: x, baslik: STATU[x].ad }))} />
                <Girdi etiket="Not" maxLength={ADIM_NOTU_EN_COK} placeholder="İsteğe bağlı" value={not} onChange={(o) => { notYaz(o.target.value); }} />
                <div className="tc-am-serit-dugmeler">
                  <Dugme tur="birincil" simge="check" disabled={statu === '' || sayi === 0} onClick={() => { t.planAc('yaz', statu === '' ? null : statu, not); }}>{sayi === 0 ? 'Yaz' : `${String(sayi)} adıma yaz`}</Dugme>
                  <Dugme simge="rotate" disabled={sayi === 0} onClick={() => { t.planAc('don', null, ''); }}>Otomatiğe dön</Dugme>
                </div>
              </>
            ) : (
              <>
                <p className="tc-am-tek-ozet"><b>{t.eksikler.length}</b> eksik: {maddeAdi(t.madde)}</p>
                <div className="tc-am-serit-dugmeler">
                  {/* Seçim varken onun işlemleri, yokken eksikleri bulan düğmeler: şerit telefonda listeyi örtmesin. */}
                  {sayi > 0 ? (
                    <>
                      <Dugme tur="birincil" simge="check" onClick={() => { t.maddeAc(t.kalemler, 'hazir', false); }}>{EYLEM_ADI.hazir}</Dugme>
                      <Dugme simge="x" onClick={() => { t.maddeAc(t.kalemler, 'eksik', false); }}>{EYLEM_ADI.eksik}</Dugme>
                      <Dugme simge="rotate" onClick={() => { t.maddeAc(t.kalemler, 'geri', false); }}>{EYLEM_ADI.geri}</Dugme>
                    </>
                  ) : (
                    <>
                      <Dugme simge="list" disabled={t.eksikler.length === 0} onClick={() => { t.yalnizSec(t.eksikler); }}>Eksikleri seç</Dugme>
                      <Dugme simge="check" disabled={t.eksikler.length === 0} onClick={() => { t.yalnizSec(t.eksikler); t.maddeAc([...t.eksikler], 'hazir', false); }}>Hepsini onayla…</Dugme>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          <p className="tc-emir-not tc-ts-not">{t.madde === null ? 'Elle durum yalnız görünümdür; otomatik durum değişince kalkar. Operatör terminalde durumu görür, notu ve yazanı görmez.'
            : 'Adım satırının Hazırlık hücresine dokunmak hazır ile hazır değil arasında geçirir; E, elle yazıldığını gösterir.'}</p>
        </div>
      )}
      {t.hazirlik.plan !== null && <MaddeOnayi plan={t.hazirlik.plan} mesgul={t.hazirlik.mesgul} planYaz={t.hazirlik.planYaz} uygula={t.hazirlik.uygula} />}
      {t.plan !== null && <PlanOnayi p={t.plan} mesgul={t.mesgul} uygula={() => { void t.uygula(t.plan!); }} vazgec={() => { t.planYaz(null); }} />}
      <SonYazimSeridi t={t} son={t.son} />
      <MaddeSonSeridi son={t.hazirlik.son} hata={t.hazirlik.hata} mesgul={t.hazirlik.mesgul} kapat={() => { t.hazirlik.sonYaz(null); }} geriAl={() => { void t.hazirlik.geriAl(); }}
        yenidenDene={() => { void t.hazirlikYenidenDene(); }} adlandir={adlandir(t)} />
    </div>
  );
}

function PlanOnayi({ p, mesgul, uygula, vazgec }: { p: Plan; mesgul: boolean; uygula: () => void; vazgec: () => void }) {
  const [ekOnay, ekOnayYaz] = useState(false);
  const hedef = p.mod === 'don' ? null : p.statu;
  const s = secimiSay(p.kalemler, hedef, p.calisanOnay);
  const atlananlar = p.kalemler.filter((k) => yazilacaklar([k], hedef, p.calisanOnay).length === 0);
  const nedeni = (k: Plan['kalemler'][number]) => ATLAMA_METNI[secimiSay([k], hedef, p.calisanOnay).nedenler[0]?.neden ?? 'emir-kapali'];
  const ek = s.yazilir > TOPLU_EK_ONAY_ESIGI;
  return (
    <div className="tc-am-serit tc-am-plan" role="region" aria-label="Yazma onayı">
      <p className="tc-am-sayim"><b>{p.kalemler.length} seçili: {s.yazilir} yazılır{s.atlanir > 0 ? `, ${String(s.atlanir)} atlanır (${s.nedenler.map((n) => `${String(n.sayi)} ${ATLAMA_METNI[n.neden]}`).join(', ')})` : ''}</b></p>
      <p className="tc-emir-not">{hedef === null ? 'Seçili adımların elle durumu kalkar; otomatik durum görünür.' : `Yazılacak durum: ${STATU[hedef].ad}.`}</p>
      {atlananlar.length > 0 && (
        <ul className="tc-am-atlananlar" aria-label="Atlanacak adımlar">
          {atlananlar.slice(0, 5).map((k) => <li key={k.anahtar}>{k.emir.emirNo} OP {k.adim.opNo}: {nedeni(k)}</li>)}
          {atlananlar.length > 5 && <li>ve {atlananlar.length - 5} adım daha</li>}
        </ul>
      )}
      {ek && <IsaretKutusu etiket={`${String(s.yazilir)} adıma yazılacak; bu ${String(TOPLU_EK_ONAY_ESIGI)} adımdan çok. Onaylıyorum.`} checked={ekOnay} onChange={(o) => { ekOnayYaz(o.target.checked); }} />}
      <div className="tc-am-serit-dugmeler">
        <Dugme tur="birincil" simge="check" yukleniyor={mesgul} disabled={s.yazilir === 0 || (ek && !ekOnay)} onClick={uygula}>
          {hedef === null ? `${String(s.yazilir)} adımı otomatiğe döndür` : `${String(s.yazilir)} adıma yaz`}
        </Dugme>
        <Dugme disabled={mesgul} onClick={vazgec}>Vazgeç</Dugme>
      </div>
    </div>
  );
}

// Sonuç eklenmeden önce de DOM'dadır (ekran okuyucu duyurur).
function SonYazimSeridi({ t, son }: { t: TopluDurum; son: SonYazim | null }) {
  const ad = adlandir(t);
  return (
    <div className="tc-am-son" role="status" aria-live="polite">
      {son !== null && (
        <>
          <span>
            {son.geriAlindi ? 'Son yazım geri alındı.'
              : `Son yazım: ${String(son.ozet.yazildi + son.ozet.kaldirildi)} adım ${son.plan.mod === 'don' ? 'otomatiğe döndü' : 'yazıldı'}${son.ozet.atlandi > 0 ? `, ${String(son.ozet.atlandi)} atlandı` : ''}${son.ozet.basarisiz.length > 0 ? `, ${String(son.ozet.basarisiz.length)} yazılamadı` : ''}.`}
          </span>
          {!son.geriAlindi && son.yazilanlar.length > 0 && <Dugme simge="back" disabled={t.mesgul} onClick={() => { void t.geriAl(); }}>Geri al</Dugme>}
          {son.ozet.basarisiz.length > 0 && <Dugme simge="rotate" disabled={t.mesgul} onClick={() => { void t.yenidenDene(); }}>Yeniden dene</Dugme>}
          <Dugme simge="x" onClick={() => { t.sonYaz(null); }} aria-label="Şeridi kapat" />
          {son.ozet.basarisiz.length > 0 && (
            <ul className="tc-am-atlananlar" aria-label="Yazılamayan adımlar">{son.ozet.basarisiz.map((b) => <li key={b.anahtar}>{ad(b.anahtar)}: {b.neden}</li>)}</ul>
          )}
        </>
      )}
      {t.hata !== null && <span role="alert" className="tc-am-hata">{t.hata}</span>}
    </div>
  );
}
