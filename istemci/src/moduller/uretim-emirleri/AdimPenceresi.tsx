import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CokSatir, Dugme, Pencere, Simge } from '../../ortak/arayuz/index.ts';
import { tarihMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { STATU, STATU_KAYNAGI } from './adim-durumu.ts';
import { useAdimKomutu } from './adim-komutu.ts';
import { GEREKCE_EN_AZ, hedefMesaji } from './adim-tablosu.ts';
import {
  emirKapali, farkMetni, gerekceYeterli, hazirlikOzeti, maddeleriAyir, maddeDugmeleri, maddeGeriAlKomutu, maddeIslemi,
  type Kalem, type MatrisMaddesi,
} from './adim-matrisi.ts';
import { MADDE, halGorunumu } from './hazirlik-bilgisi.ts';
import { OpOzelBolumu } from './OpOzelBolumu.tsx';
import { adimAdedi, type ListedenGelis } from './gorunum.ts';
import { SonDurumHucresi, StatuHucresi } from './DurumHucreleri.tsx';
import './adim-matrisi.css';

// 3738, 5655: adımın penceresi. Durumu, son durumu ve hazırlık maddeleri tek yerde; maddeler tek tek onaylanır, elle eksik işaretlenir, elle değer
// geri alınır. Durum ve son durum listedeki hücrelerin kendisidir; komutlar emir sayfasındakilerle aynı uçlara gider.
interface Ozellikler {
  kalem: Kalem;
  yazabilir: boolean;
  // Biten listede emrin sayfasından gelinmiş gibi Geri çalışsın diye listenin adresi.
  liste: string;
  kapat: () => void;
  yenile: () => Promise<void>;
}

const maddeGorunumu = (m: MatrisMaddesi) => {
  if (m.elle === null) return halGorunumu(m.madde, m.hal);
  if (m.elle.tur === 'hazir') return { ton: 'tamam' as const, simge: 'check' as const, ad: 'Hazır', aciklama: '' };
  return { ton: MADDE[m.madde].uyarir ? 'uyari' as const : 'hata' as const, simge: 'x' as const, ad: 'Hazır değil', aciklama: '' };
};
const altSatir = (m: MatrisMaddesi): string => {
  if (m.elle !== null) {
    return `Elle ${m.elle.tur === 'hazir' ? 'hazır' : 'hazır değil'}: ${m.elle.kisiAdi ?? 'Kişi'} · ${zamanMetni(m.elle.zaman)}${m.elle.gerekce === null ? '' : ` · ${m.elle.gerekce}`}`;
  }
  if (m.hal === 'gerekmez') return 'Bu OP\'de gerekmiyor';
  if (m.hal === 'tamam') return 'Sistem doğruladı';
  if (m.hal === 'eksik') return 'Sistem: eksik';
  if (m.hal === 'muaf') return 'Müdür muaf tuttu';
  return 'Sistem bu maddeyi denetlemiyor';
};

export function AdimPenceresi({ kalem, yazabilir, liste, kapat, yenile }: Ozellikler) {
  const { emir, adim } = kalem;
  const kapali = emirKapali(emir);
  const duzenler = yazabilir && !kapali;
  const baslik = `${emir.emirNo} · OP ${String(adim.opNo)} ${adim.ad}`;
  const komut = useAdimKomutu(emir.emirId, adim.isEmriId, () => undefined);
  // Gerekçe isteyen madde: durduran maddenin elle onayı ya da elle eksiği (2893-2 b).
  const [gerekceli, gerekceliYaz] = useState<{ madde: MatrisMaddesi['madde']; hedef: 'hazir' | 'eksik' } | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const sonra = () => { void yenile(); };
  const kapatGerekce = () => { gerekceliYaz(null); gerekceYaz(''); };

  const maddeYaz = (m: MatrisMaddesi, hedef: 'hazir' | 'eksik') => {
    const { komut: k, gerekceIster } = maddeIslemi(adim, m, hedef);
    if (gerekceIster) { gerekceliYaz({ madde: m.madde, hedef }); gerekceYaz(''); return; }
    // Geri al yeniden yazım değil, önceki elle değeri döndürür (bildirimdeki "Geri al").
    const geri = maddeGeriAlKomutu(adim, m).geri;
    komut.yap({ ...k, mesaj: k.yol === 'hazirlik-onay-kaldir' ? `${MADDE[m.madde].ad}: otomatiğe döndü` : hedefMesaji(m, hedef), geri: { ...geri, sonra }, sonra });
  };
  const gerekceKaydet = (m: MatrisMaddesi, hedef: 'hazir' | 'eksik') => {
    const { komut: k } = maddeIslemi(adim, m, hedef);
    const geri = maddeGeriAlKomutu(adim, m).geri;
    komut.yap({ ...k, govde: { ...k.govde, gerekce: gerekce.trim() }, mesaj: hedefMesaji(m, hedef), geri: { ...geri, sonra }, sonra: () => { kapatGerekce(); sonra(); } });
  };
  const elleGeriAl = (m: MatrisMaddesi) => {
    const { ileri, geri } = maddeGeriAlKomutu(adim, m);
    komut.yap({ ...ileri, mesaj: `${MADDE[m.madde].ad}: otomatiğe döndü`, geri: { ...geri, sonra }, sonra });
  };

  const maddeSatiri = (m: MatrisMaddesi) => {
    const tanim = MADDE[m.madde];
    const gv = maddeGorunumu(m);
    const d = maddeDugmeleri(m);
    const durduran = !tanim.uyarir;
    const kilit = !duzenler || komut.mesgul;
    const acik = gerekceli?.madde === m.madde ? gerekceli : null;
    return (
      <li key={m.madde} className="tc-am-madde" data-ton={gv.ton}>
        <span className="tc-am-madde-ad">
          <span className={`tc-am-madde-simge tc-am-ton-${gv.ton}`}><Simge ad={gv.simge} boyut="k" /></span>
          <span>
            <b>{tanim.ad}</b>
            {durduran && <span className="tc-am-durduran" title="Eksikse iş emri başlamaz"><Simge ad="lock" boyut="k" />durduran</span>}
            <small>{altSatir(m)}</small>
          </span>
        </span>
        <span className="tc-am-madde-eylem">
          <Dugme simge="check" disabled={kilit || !d.onayla} aria-label={`${tanim.ad}: onayla`} title="Onayla" onClick={() => { maddeYaz(m, 'hazir'); }} />
          <Dugme simge="x" disabled={kilit || !d.eksik} aria-label={`${tanim.ad}: eksik işaretle`} title="Eksik" onClick={() => { maddeYaz(m, 'eksik'); }} />
          <Dugme simge="rotate" disabled={kilit || !d.geriAl} aria-label={`${tanim.ad}: elle değeri geri al`} title="Geri al" onClick={() => { elleGeriAl(m); }} />
        </span>
        {acik !== null && (
          <div className="tc-am-gerekce" role="group" aria-label={`${tanim.ad}: gerekçe`}>
            <CokSatir etiket="Gerekçe" rows={2} autoFocus value={gerekce} placeholder={`Zorunlu, en az ${String(GEREKCE_EN_AZ)} karakter`}
              ipucu={`${acik.hedef === 'hazir' ? 'Elle hazır için' : 'Elle eksik için'} gerekçe yazın; bu madde eksikken iş emri başlamaz.`}
              onChange={(o) => { gerekceYaz(o.target.value); }} />
            <span className="tc-am-gerekce-dugmeler">
              <Dugme tur="birincil" simge="check" disabled={komut.mesgul || !gerekceYeterli(gerekce)} onClick={() => { gerekceKaydet(m, acik.hedef); }}>Kaydet</Dugme>
              <Dugme onClick={kapatGerekce}>Vazgeç</Dugme>
            </span>
          </div>
        )}
      </li>
    );
  };

  const ozet = hazirlikOzeti(adim);
  const { gerekli, gerekmez } = maddeleriAyir(adim.maddeler);
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={baslik} altBaslik={`${emir.urun.ad}${emir.teslim === null ? '' : ` · termin ${tarihMetni(emir.teslim)}`}`} alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      <div className="tc-am-panel-ic">
      <div className="tc-am-panel-sol">
        <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal tc-am-emri-ac" to={`/uretim-emirleri/${String(emir.emirId)}`} state={{ liste } satisfies ListedenGelis}>Emri aç</Link>
        <div className="tc-am-panel-hucreler">
          <span className="tc-emir-alt-satir">Durum</span>
          <StatuHucresi emirId={emir.emirId} emirNo={emir.emirNo} emirDurumu={emir.durum} adim={adim} yazilir={yazabilir} />
          <span className="tc-emir-alt-satir">Son durum</span>
          {<SonDurumHucresi emirId={emir.emirId} emirNo={emir.emirNo} isEmriId={adim.isEmriId} baslik={baslik} sonDurum={adim.sonDurum} yazilir={yazabilir} />}
          <span className="tc-emir-alt-satir">Hazırlık</span>
          <span>{ozet.toplam === 0 ? 'Gerekli madde yok' : `${String(ozet.tamam)} / ${String(ozet.toplam)} hazır${ozet.eksik > 0 ? `, ${String(ozet.eksik)} eksik` : ''}`}{adim.sablondanFark > 0 && <small className="tc-emir-alt-satir">{farkMetni(adim.sablondanFark)}</small>}</span>
        </div>
        <dl className="tc-am-ayrinti">
          <dt>Sistem</dt><dd>{STATU[adim.sistemStatusu].ad}<small>{STATU_KAYNAGI[adim.sistemStatusu]}</small></dd>
          <dt>İlerleme</dt><dd>{adimAdedi(adim)}</dd>
        </dl>
        {kapali && <p className="tc-emir-not">Emir bitti; elle durum ve hazırlık yazılmaz.</p>}
        {!yazabilir && <p className="tc-emir-not"><Simge ad="lock" boyut="k" /> Yazma yetkiniz yok.</p>}
      </div>
      <div className="tc-am-panel-sag">
        <section className="tc-am-bolum" aria-label="Hazırlık maddeleri">
          <h4>Hazırlık maddeleri{adim.maddeler.length > 0 ? ` · ${String(gerekli.length)} gerekli` : ''}</h4>
          {adim.maddeler.length === 0 ? <p className="tc-emir-not">Bu adımın hazırlık maddesi yok.</p>
            : gerekli.length === 0 ? <p className="tc-emir-not">Bu adımda gerekli madde yok.</p>
              : <ul className="tc-am-maddeler">{gerekli.map(maddeSatiri)}</ul>}
          {gerekmez.length > 0 && (
            <details className="tc-am-gerekmez">
              <summary>Gerekmeyen {gerekmez.length} madde</summary>
              <ul className="tc-am-maddeler" aria-label="Gerekmeyen maddeler">{gerekmez.map(maddeSatiri)}</ul>
            </details>
          )}
        </section>
        <OpOzelBolumu emirId={emir.emirId} isEmriId={adim.isEmriId} duzenler={duzenler} maddeler={adim.maddeler} yenile={yenile} />
      </div>
      </div>
    </Pencere>
  );
}
