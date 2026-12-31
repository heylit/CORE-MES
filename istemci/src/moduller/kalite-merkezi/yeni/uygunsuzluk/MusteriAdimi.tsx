import { useState } from 'react';
import { CokSatir, Dugme, FormHucre, FormIzgara, Girdi, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useAcilisParcasi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { trd } from '../bicim.ts';
import { bugun } from '../kurallar.ts';
import type { Vir } from '../tipler.ts';
import { ncrKarari, VIR_TASLAK } from '../vir/vir-kurallari.ts';
import { CEVAP_GELDI, kapandiMi, kararsizMi, virDurumu } from './asama.ts';
import { Bolum, useAdimYazimi, useYazili } from './ortak.tsx';
import type { AdimOzellikleri } from './KayitPenceresi.tsx';
import { adetOku, cevapKarari } from './yazma.ts';

type Ozellikler = AdimOzellikleri & { v: Vir; formuAc: () => void; karariDegistir?: () => void };

export const MusteriAdimi = (p: Ozellikler) => (virDurumu(p.v) === VIR_TASLAK ? <Taslak key="taslak" {...p} /> : <Cevap key="cevap" {...p} />);

const adetMetni = (v: Vir): string => (v.etkilenen === null || v.etkilenen === undefined ? '' : String(v.etkilenen).replace('.', ','));

function Taslak({ yetki, komut, v: canli, formuAc, karariDegistir }: Ozellikler) {
  const [d, dYaz] = useState<{ adet?: string; gerekce?: string; tamir?: string }>({});
  const [denendi, denendiYaz] = useState(false);
  const ilk = { adet: adetMetni(canli), gerekce: canli.gerekce ?? '', tamir: canli.tamirAdimlari ?? '' };
  const adet = d.adet ?? ilk.adet, gerekce = d.gerekce ?? ilk.gerekce, tamir = d.tamir ?? ilk.tamir;
  const yazili = adet !== ilk.adet || gerekce !== ilk.gerekce || tamir !== ilk.tamir;
  useYazili(yazili);
  const { kayit: v, yeni, al } = useAcilisParcasi<Vir>(canli, (x) => [x.etkilenen, x.gerekce, x.tamirAdimlari, x.talep, x.durum], yazili);
  const adim = useAdimYazimi(yeni === null ? undefined : () => { al(yeni); dYaz({}); });
  const tamirli = v.talep === 'Tamir';
  const adetHatasi = adetOku(adet) === null ? 'Etkilenen adedi yazın.' : undefined;
  const yaz = (gonder: boolean) => () => {
    if (adet.trim() !== '' || gonder) if (adetHatasi !== undefined) { denendiYaz(true); return; }
    if (gonder && (gerekce.trim() === '' || (tamirli && tamir.trim() === ''))) { denendiYaz(true); return; }
    adim.yaz(async () => {
      await komut.kaydet('vir', {
        ...v, etkilenen: adetOku(adet), gerekce: gerekce.trim(), ...(tamirli ? { tamirAdimlari: tamir.trim() } : {}), durum: gonder ? 'Müşteride' : VIR_TASLAK, ...(gonder ? { gonderim: bugun() } : {}),
      });
      dYaz({});
    });
  };
  if (!yetki.yaz) return <Bolum baslik="Müşteri onayı" no={v.no} alt={<Rozet ton="uyari">Gönderilecek</Rozet>}><p className="tc-km-soluk">{v.talep} talebi hazırlanıyor.</p></Bolum>;
  return (
    <Bolum baslik="Müşteri onayı" no={v.no} etkin alt={<Rozet ton="uyari">Gönderilecek</Rozet>}>
      <p className="tc-km-soluk">İstenen karar: {v.talep}. Müşteri kabul etmezse ürün kararı Hurda olur.</p>
      <FormIzgara>
        <FormHucre genislik="kisa"><Girdi etiket="Etkilenen adet" required inputMode="decimal" value={adet} hata={denendi ? adetHatasi : undefined} onChange={(e) => { dYaz({ ...d, adet: e.target.value }); }} /></FormHucre>
        <FormHucre genislik="tam"><CokSatir etiket="Teknik gerekçe" required rows={2} value={gerekce} hata={denendi && gerekce.trim() === '' ? 'Müşteriye göndermek için yazılmalı.' : undefined} onChange={(e) => { dYaz({ ...d, gerekce: e.target.value }); }} /></FormHucre>
        {tamirli && <FormHucre genislik="tam"><CokSatir etiket="Tamir adımları" required rows={2} value={tamir} hata={denendi && tamir.trim() === '' ? 'Tamir talebinde yazılmalı.' : undefined} onChange={(e) => { dYaz({ ...d, tamir: e.target.value }); }} /></FormHucre>}
      </FormIzgara>
      {adim.hata}
      <div className="tc-km-u-ayir">
        <span className="tc-km-u-sira">
          <Dugme simge="edit" onClick={formuAc}>Talep formunu aç</Dugme>
          {karariDegistir && <Dugme simge="back" onClick={karariDegistir}>Karara dön</Dugme>}
        </span>
        <span className="tc-km-u-sira">
          <Dugme disabled={!yazili || adim.suruyor} onClick={yaz(false)}>Taslağı kaydet</Dugme>
          {yetki.kapat && <Dugme tur="birincil" yukleniyor={adim.suruyor} onClick={yaz(true)}>Müşteriye gönderildi</Dugme>}
        </span>
      </div>
      {!yetki.kapat && <p className="tc-km-soluk">Müşteriye kalite mühendisi gönderir.</p>}
    </Bolum>
  );
}

function Cevap({ veri, yetki, komut, v: canli, ncrYaz, formuAc }: Ozellikler) {
  const { bildir } = useBildirim();
  const [yetkili, yetkiliYaz] = useState('');
  const [tarih, tarihYaz] = useState(bugun);
  const [sart, sartYaz] = useState('');
  const [denendi, denendiYaz] = useState(false);
  const [ret, retYaz] = useState(false);
  const yazili = yetkili.trim() !== '' || sart.trim() !== '';
  useYazili(yazili);
  const { kayit: v, yeni, al } = useAcilisParcasi<Vir>(canli, (x) => [x.musteriKarari, x.musteriYetkili, x.musteriOnayTarihi, x.ozelSartlar, x.durum], yazili);
  const adim = useAdimYazimi(yeni === null ? undefined : () => { al(yeni); yetkiliYaz(''); sartYaz(''); });
  const n = veri.ncr.find((x) => x._id === v.ncrRef);
  const acikNcr = n !== undefined && !kapandiMi(n);
  const kararDurur = acikNcr && !kararsizMi(n);
  const eksik = yetkili.trim() === '' || tarih === '';
  const cevapla = (kabul: boolean) => () => {
    if (eksik) { denendiYaz(true); return; }
    adim.yaz(async () => {
      const yeniV: Vir = { ...v, musteriYetkili: yetkili.trim(), musteriOnayTarihi: tarih, ozelSartlar: sart.trim(), musteriKarari: cevapKarari(v, kabul), durum: CEVAP_GELDI };
      const ncr = ncrKarari(n, yeniV);
      await komut.kaydet('vir', yeniV);
      if (ncr === null) return;
      // Talep ile uygunsuzluk iki ayrı kayıttır: ikincisi düşerse karar adımındaki "Kararı uygunsuzluğa yaz" onu tamamlar.
      try {
        if (await ncrYaz(ncr) === null) bildir('hata', 'Müşterinin cevabı kaydedildi, uygunsuzluğun kararı yazılmadı. "Kararı uygunsuzluğa yaz" ile tamamlayın.');
      } catch (e) {
        bildir('hata', `Müşterinin cevabı kaydedildi ama uygunsuzluğun kararı yazılamadı: ${hataIletisi(e, 'bilinmeyen hata')}`);
      }
    });
  };
  const ozet = <p className="tc-km-soluk">{v.talep} talebi {trd(v.gonderim)} tarihinde gönderildi.</p>;
  if (!yetki.kapat) return <Bolum baslik="Müşteri onayı" no={v.no} alt={<Rozet ton="bilgi">Cevap bekleniyor</Rozet>}>{ozet}</Bolum>;
  const adet = v.etkilenen ? `${adetMetni(v)} adet için karar` : 'Karar';
  return (
    <Bolum baslik="Müşteri onayı" no={v.no} etkin alt={<Rozet ton="bilgi">Cevap bekleniyor</Rozet>}>
      {ozet}
      <FormIzgara>
        <FormHucre genislik="orta"><Girdi etiket="Müşteri yetkilisi" required value={yetkili} hata={denendi && yetkili.trim() === '' ? 'Kimin cevapladığını yazın.' : undefined} onChange={(e) => { yetkiliYaz(e.target.value); }} /></FormHucre>
        <FormHucre genislik="orta"><Girdi etiket="Cevap tarihi" required type="date" value={tarih} hata={denendi && tarih === '' ? 'Tarihi yazın.' : undefined} onChange={(e) => { tarihYaz(e.target.value); }} /></FormHucre>
        <FormHucre genislik="tam"><Girdi etiket="Özel şart" value={sart} onChange={(e) => { sartYaz(e.target.value); }} /></FormHucre>
      </FormIzgara>
      {adim.hata}
      {ret ? (
        <div className="tc-km-u-ayir" role="group" aria-label="Ret onayı">
          <strong>{kararDurur ? `Uygunsuzluğun kararı (${n.mrb ?? ''}) değişmeyecek.` : acikNcr ? `${adet} Hurda yazılacak.` : 'Ret talebe işlenecek.'}</strong>
          <span className="tc-km-u-sira">
            <Dugme disabled={adim.suruyor} onClick={() => { retYaz(false); }}>Vazgeç</Dugme>
            <Dugme tur="tehlike" yukleniyor={adim.suruyor} onClick={cevapla(false)}>{acikNcr && !kararDurur ? 'Hurda yaz' : 'Reddi işle'}</Dugme>
          </span>
        </div>
      ) : (
        <div className="tc-km-u-ayir">
          <Dugme simge="edit" onClick={formuAc}>Talep formunu aç</Dugme>
          <span className="tc-km-u-sira">
            <Dugme disabled={adim.suruyor} onClick={() => { if (eksik) denendiYaz(true); else retYaz(true); }}>Kabul etmedi</Dugme>
            <Dugme tur="birincil" yukleniyor={adim.suruyor} onClick={cevapla(true)}>Onayladı</Dugme>
          </span>
        </div>
      )}
    </Bolum>
  );
}
