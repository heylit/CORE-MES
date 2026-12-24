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
import { useIzinKarari } from '../ortak/izin-karari.ts';
import { IzinBasamaklari } from '../ortak/IzinOnayi.tsx';
import { ekipKimlikleri } from '../rol.ts';
import type { Devam, Pozisyon } from '../tipler.ts';
import { useIkKomutu } from '../veri.ts';
import {
  bekleyenMesailer, izinGunuMetni, KADRO_BEKLIYOR, onayOzeti, calisiyorMu, IZIN_ONAYLI, IZIN_RED, sayi, siramdakiTalepler, sonKararlar, sayiMetni,
} from './kurallar.ts';
import {
  bugun, KisaListe, useYaz,
} from './parcalar.tsx';

// Onaylar (app.js viewApprovals): onay sırası kişide olan izin talepleri, ekibin mesai ve kadro talepleri, son kararlar. İzin onaycısı
// kişinin yöneticisi olmayabilir (Genel Müdür Yardımcısı, İnsan Kaynakları); sırayı sunucu söyler (4879-2).
export function Onaylar(o: IkEkranOzellikleri) {
  const komut = useIkKomutu();
  const yaz = useYaz();
  const { karar, calisiyor } = useIzinKarari();
  const me = o.ben;
  const t = bugun();
  const personeller = o.depo.tur('emp');
  const izinler = o.depo.tur('leave');
  const ekip = me ? ekipKimlikleri(personeller.filter((p) => calisiyorMu(p, t)), o.depo.tur('dept'), me.id) : new Set<string>();
  const bekleyen = siramdakiTalepler(izinler, o.depo.izinOnaylari);
  const mesailer = me && o.yetki.devamOnay ? bekleyenMesailer(o.depo.tur('att'), ekip) : [];
  // Kadro talebini ekip ve departmana göre sunucu süzer; İK kendi listesini İşe alım'da onaylar.
  const kadrolar = o.yetki.pozisyonOnay && !o.yetki.oku ? o.depo.tur('job').filter((j) => j.durum === KADRO_BEKLIYOR) : [];
  const toplam = bekleyen.length + mesailer.length + kadrolar.length;
  const ad = (id: string | undefined) => adSoyad(personeller.find((p) => p.id === id));
  useSayfaKomutlari('ik-onay', bekleyen.map((l) => ({
    anahtar: l.id, baslik: `${ad(l.empId)}: ${l.tur}`, simge: 'check' as const, aciklama: `${tarih(l.baslangic)} – ${tarih(l.bitis)}`,
    sozcukler: ['onay', 'izin', ad(l.empId)], calistir: () => { document.getElementById(`tc-ikm-talep-${l.id}`)?.focus(); },
  })));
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
  const onayla = (k: Devam | Pozisyon, ileti: string) => yaz(() => komut.kaydet(k), ileti, 'Onay kaydedilemedi.');
  const kararlar = sonKararlar(izinler, ekip);

  return (
    <>
      <SayfaBasligi
        baslik="Onaylar" simge="check"
        alt={toplam ? `${onayOzeti(bekleyen.length, mesailer.length, kadrolar.length)} onayınızı bekliyor.` : 'Onayınızı bekleyen talep yok.'}
      />
      {toplam === 0 ? (
        <DurumKutusu durum="bos" mesaj="Bekleyen talep yok">
          <p>Sıra size gelen izin talepleri ile ekibinizin mesai ve kadro talepleri burada görünür.</p>
        </DurumKutusu>
      ) : (
        <ul className="tc-ikm-talepler">
          {bekleyen.map((l) => {
            const kisi = personeller.find((p) => p.id === l.empId) ?? null;
            const onay = o.depo.izinOnaylari.get(l.id)!;
            const gecti = (l.baslangic ?? '') < t;
            const alt = [
              // Sunucunun kalanı yalnız onaylı izinleri düşer; onaylanırsa kalan için bekleyen talebin günü de düşülür (413/3 b).
              onay.kalan === null ? null : `Onaylanırsa kalan yıllık izin ${sayiMetni(onay.kalan - sayi(l.gun))} gün.`,
              onay.adina === null ? null : `${onay.adina} adına vekâleten onaylıyorsunuz.`,
              l.aciklama ? `Açıklama: ${l.aciklama}.` : null,
              l.talepTarihi ? `Talep ${tarih(l.talepTarihi)}.` : null,
            ].filter(Boolean).join(' ');
            return (
              <li key={l.id} id={`tc-ikm-talep-${l.id}`} tabIndex={-1} className="tc-ikm-talep" data-gecikti={gecti ? '' : undefined}>
                <div className="tc-ikm-talep-govde tc-ik-uzun-metin">
                  <KisiHucresi personel={kisi} alt={kisi?.pozisyon} />
                  <b>{l.tur}: {tarih(l.baslangic)} – {tarih(l.bitis)}, {izinGunuMetni(l.gun)}</b>
                  {alt && <small className="tc-ikm-soluk">{alt}</small>}
                  {gecti && <small className="tc-ikm-uyari"><Simge ad="alert" boyut="k" />İznin başlangıç tarihi geçti.</small>}
                  {onay.cakisan.length > 0 && (
                    <small className="tc-ikm-uyari">
                      <Simge ad="alert" boyut="k" />
                      Aynı tarihlerde birimden {onay.cakisan.length} kişi izinde:{' '}
                      {onay.cakisan.map((x) => `${x.ad}${x.bekliyor ? ' (bekliyor)' : ''}`).join(', ')}
                    </small>
                  )}
                  <IzinBasamaklari onay={onay} />
                </div>
                {o.yetki.izinOnay && (
                  <div className="tc-ikm-talep-eylem">
                    <Dugme tur="birincil" disabled={calisiyor} data-onay-eylemi="onayla" onClick={() => { void karar(l.id, kisi, IZIN_ONAYLI); }}>Onayla</Dugme>
                    <Dugme disabled={calisiyor} data-onay-eylemi="reddet" onClick={() => { void karar(l.id, kisi, IZIN_RED); }}>Reddet</Dugme>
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
        <Kart baslik="Ekibinizde son kararlar">
          <KisaListe satirlar={kararlar.map((l) => ({
            anahtar: l.id, baslik: `${ad(l.empId)}: ${l.tur}, ${tarih(l.baslangic)} – ${tarih(l.bitis)}`,
            sag: <span className="tc-ikm-sag"><IzinCipi durum={l.durum} /><small className="tc-ikm-soluk">{tarih(l.karar)}</small></span>,
          }))} />
        </Kart>
      )}
    </>
  );
}
