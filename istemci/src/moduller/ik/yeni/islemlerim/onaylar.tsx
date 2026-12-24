import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { adrestekiOnayEylemi, ONAY_EYLEMI_PARAMETRESI } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import {
  DurumKutusu, Dugme, Kart, SayfaBasligi, Simge,
} from '../../../../ortak/arayuz/index.ts';
import { useSayfaKomutlari } from '../../../../ortak/rota/sayfa-komutlari.ts';
import { adSoyad, tarih } from '../bicim.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { KisiHucresi } from '../ortak/KisiHucresi.tsx';
import { IzinCipi } from '../ortak/DurumCipi.tsx';
import { ekipKimlikleri } from '../rol.ts';
import type { Devam, Izin, Pozisyon } from '../tipler.ts';
import { useIkKomutu } from '../veri.ts';
import {
  bekleyenMesailer, izinGunuMetni, KADRO_BEKLIYOR, onayOzeti,
  bekleyenTalepler, cakisanEkipIzinleri, calisiyorMu, IZIN_BEKLIYOR, IZIN_ONAYLI, IZIN_RED, sayi, sonKararlar, YILLIK_IZIN, sayiMetni,
} from './kurallar.ts';
import {
  BagliDegil, bugun, izinBakiyesi, KisaListe, useYaz,
} from './parcalar.tsx';

// Onaylar (app.js viewApprovals): ekibin bekleyen izin talepleri ve son kararlar. Karar ucu `ik.izin-onay` ister (214 a).
export function Onaylar(o: IkEkranOzellikleri) {
  const komut = useIkKomutu();
  const yaz = useYaz();
  const me = o.ben;
  const t = bugun();
  const personeller = o.depo.tur('emp');
  const izinler = o.depo.tur('leave');
  const ekip = me ? ekipKimlikleri(personeller.filter((p) => calisiyorMu(p, t)), o.depo.tur('dept'), me.id) : new Set<string>();
  const bekleyen = bekleyenTalepler(izinler, ekip);
  const mesailer = me && o.yetki.devamOnay ? bekleyenMesailer(o.depo.tur('att'), ekip) : [];
  // Kadro talebini ekip ve departmana göre sunucu süzer; İK kendi listesini İşe alım'da onaylar.
  const kadrolar = o.yetki.pozisyonOnay && !o.yetki.oku ? o.depo.tur('job').filter((j) => j.durum === KADRO_BEKLIYOR) : [];
  const toplam = bekleyen.length + mesailer.length + kadrolar.length;
  const ad = (id: string | undefined) => adSoyad(personeller.find((p) => p.id === id));
  useSayfaKomutlari('ik-onay', me ? bekleyen.map((l) => ({
    anahtar: l.id, baslik: `${ad(l.empId)}: ${l.tur}`, simge: 'check' as const, aciklama: `${tarih(l.baslangic)} – ${tarih(l.bitis)}`,
    sozcukler: ['onay', 'izin', ad(l.empId)], calistir: () => { document.getElementById(`tc-ikm-talep-${l.id}`)?.focus(); },
  })) : null);
  // Bildirim ve e-posta talebi `?talep=` ile açar (3431 a): talep satırı odak alır, e-postadaki eylemin düğmesi görünür alana alınır.
  // Onayla ve Reddet doğrudan yazar; düğmeye odak verilirse tek Enter kararı verirdi.
  const [adres, adresYaz] = useSearchParams();
  const hedefTalep = adres.get('talep');
  const eylem = adrestekiOnayEylemi(adres);
  const hedefBekliyor = hedefTalep !== null && bekleyen.some((l) => l.id === hedefTalep);
  const odaklanan = useRef<string | null>(null);
  useEffect(() => {
    if (hedefTalep === null || !hedefBekliyor || odaklanan.current === hedefTalep) return;
    odaklanan.current = hedefTalep;
    const kok = document.getElementById(`tc-ikm-talep-${hedefTalep}`);
    kok?.focus();
    const dugme = eylem === null ? null : kok?.querySelector<HTMLElement>(`[data-onay-eylemi="${eylem}"]`);
    if (typeof dugme?.scrollIntoView === 'function') dugme.scrollIntoView({ block: 'center' });
    if (eylem !== null) adresYaz((a) => { const y = new URLSearchParams(a); y.delete(ONAY_EYLEMI_PARAMETRESI); return y; }, { replace: true });
  }, [hedefTalep, hedefBekliyor, eylem, adresYaz]);
  if (!me) return <BagliDegil baslik="Onaylar" simge="check" />;

  const karar = (l: Izin, durum: typeof IZIN_ONAYLI | typeof IZIN_RED) => yaz(
    () => komut.kaydet({ ...l, durum, karar: t, onaylayanId: me.id }),
    durum === IZIN_ONAYLI ? `${ad(l.empId)} için izin onaylandı.` : 'İzin talebi reddedildi.',
    'Karar kaydedilemedi.',
  );
  const onayla = (k: Devam | Pozisyon, ileti: string) => yaz(() => komut.kaydet(k), ileti, 'Onay kaydedilemedi.');
  const kararlar = sonKararlar(izinler, ekip);

  return (
    <>
      <SayfaBasligi
        baslik="Onaylar" simge="check"
        alt={toplam ? `Ekibinizden ${onayOzeti(bekleyen.length, mesailer.length, kadrolar.length)} onayınızı bekliyor.` : 'Ekibinizden bekleyen talep yok.'}
      />
      {toplam === 0 ? (
        <DurumKutusu durum="bos" mesaj="Bekleyen talep yok">
          <p>Ekibinizden yeni izin, mesai ya da kadro talebi geldiğinde burada görünür.</p>
        </DurumKutusu>
      ) : (
        <ul className="tc-ikm-talepler">
          {bekleyen.map((l) => {
            const kisi = personeller.find((p) => p.id === l.empId) ?? null;
            // Motorun kalanı yalnız onaylı izinleri düşer; onaylanırsa kalan için bekleyen talebin günü de düşülür (413/3 b).
            const bakiye = kisi && o.motor && l.tur === YILLIK_IZIN ? izinBakiyesi(o.motor, kisi) : null;
            const cakisan = cakisanEkipIzinleri(l, izinler, ekip);
            const alt = [
              bakiye ? `Onaylanırsa kalan yıllık izin ${sayiMetni(bakiye.kalan - (l.durum === IZIN_BEKLIYOR ? sayi(l.gun) : 0))} gün.` : null,
              l.aciklama ? `Açıklama: ${l.aciklama}.` : null,
              l.talepTarihi ? `Talep ${tarih(l.talepTarihi)}.` : null,
            ].filter(Boolean).join(' ');
            return (
              <li key={l.id} id={`tc-ikm-talep-${l.id}`} tabIndex={-1} className="tc-ikm-talep" data-gecikti={(l.baslangic ?? '') < t ? '' : undefined}>
                <div className="tc-ikm-talep-govde tc-ik-uzun-metin">
                  <KisiHucresi personel={kisi} alt={kisi?.pozisyon} />
                  <b>{l.tur}: {tarih(l.baslangic)} – {tarih(l.bitis)}, {izinGunuMetni(l.gun)}</b>
                  {alt && <small className="tc-ikm-soluk">{alt}</small>}
                  {cakisan.length > 0 && (
                    <small className="tc-ikm-uyari">
                      <Simge ad="alert" boyut="k" />
                      Aynı tarihlerde ekipten {cakisan.length} kişi izinde:{' '}
                      {cakisan.map((x) => `${ad(x.empId)}${x.durum === IZIN_BEKLIYOR ? ' (bekliyor)' : ''}`).join(', ')}
                    </small>
                  )}
                </div>
                {o.yetki.izinOnay && (
                  <div className="tc-ikm-talep-eylem">
                    <Dugme tur="birincil" disabled={komut.calisiyor} data-onay-eylemi="onayla" onClick={() => { void karar(l, IZIN_ONAYLI); }}>Onayla</Dugme>
                    <Dugme disabled={komut.calisiyor} data-onay-eylemi="reddet" onClick={() => { void karar(l, IZIN_RED); }}>Reddet</Dugme>
                  </div>
                )}
              </li>
            );
          })}
          {mesailer.map((d) => {
            const kisi = personeller.find((p) => p.id === d.empId) ?? null;
            return (
              <li key={d.id} className="tc-ikm-talep">
                <div className="tc-ikm-talep-govde tc-ik-uzun-metin">
                  <KisiHucresi personel={kisi} alt={kisi?.pozisyon} />
                  <b>{d.tur}: {tarih(d.tarih)}, {sayiMetni(sayi(d.saat))} saat</b>
                  {d.aciklama && <small className="tc-ikm-soluk">Açıklama: {d.aciklama}</small>}
                </div>
                <div className="tc-ikm-talep-eylem">
                  <Dugme tur="birincil" disabled={komut.calisiyor} onClick={() => { void onayla({ ...d, onay: 'Onaylandı' }, `${ad(d.empId)} için mesai onaylandı.`); }}>Mesaiyi onayla</Dugme>
                </div>
              </li>
            );
          })}
          {kadrolar.map((j) => (
            <li key={j.id} className="tc-ikm-talep">
              <div className="tc-ikm-talep-govde tc-ik-uzun-metin">
                <b>Kadro talebi: {j.baslik}{j.adet ? `, ${sayiMetni(j.adet)} kişi` : ''}</b>
                {(j.gerekce || j.talepEdenId) && (
                  <small className="tc-ikm-soluk">{[j.gerekce, j.talepEdenId ? `Talep eden ${ad(j.talepEdenId)}` : null].filter(Boolean).join('. ')}</small>
                )}
              </div>
              <div className="tc-ikm-talep-eylem">
                <Dugme tur="birincil" disabled={komut.calisiyor} onClick={() => { void onayla({ ...j, durum: 'Açık' }, 'Kadro talebi onaylandı.'); }}>Kadroyu onayla</Dugme>
              </div>
            </li>
          ))}
        </ul>
      )}
      {kararlar.length > 0 && (
        <Kart baslik="Son kararlarınız">
          <KisaListe satirlar={kararlar.map((l) => ({
            anahtar: l.id, baslik: `${ad(l.empId)}: ${l.tur}, ${tarih(l.baslangic)} – ${tarih(l.bitis)}`,
            sag: <span className="tc-ikm-sag"><IzinCipi durum={l.durum} /><small className="tc-ikm-soluk">{tarih(l.karar)}</small></span>,
          }))} />
        </Kart>
      )}
    </>
  );
}
