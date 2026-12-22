import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Bant, Dugme, OnayPenceresi, type MenuOgesi } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { ayirmaNedeni } from '../merkez/birlestirme.ts';
import { ikinciAlimUyarisi } from '../merkez/guncelleme-grubu.ts';
import { S, backend, yazimSonucu, yenile } from '../merkez/store.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { eylemCalistir, toast } from '../merkez/ui.ts';
import { merkezAbone, merkezSurumu } from '../merkez/views.ts';
import { anahtarlar } from './ortak.ts';

// 4681: satın almanın talep işlemleri (düzenle, iptal, sil, onay formu, ayır) herkesin gördüğü talep sayfasındadır; ayrı sayfaları yoktur.
// Kuralları ve pencereleri merkezindir (merkez/ui.ts); sayfa gömülü Merkez ile onları adıyla çağırır.

/** Talebin satın alma kaydı (teklif, karar, fiyat geçmişi). Merkez yüklenene kadar null; kayıt değişince talebin sayfası yeniden okunur. */
export function useSatinAlmaTalebi(t: Talebim, acik: boolean): { r: PurchaseRequest | null; hazir: boolean } {
  useSyncExternalStore(merkezAbone, merkezSurumu);
  const hazir = acik && S.ready;
  const r = hazir ? S.requests[t.id] ?? null : null;
  const istemci = useQueryClient();
  const damga = r === null ? null : `${r.status}:${String(r.updatedAt)}`;
  const oncekiDamga = useRef(damga);
  useEffect(() => {
    const once = oncekiDamga.current;
    oncekiDamga.current = damga;
    if (once === null || damga === null || once === damga) return;
    // Kayıt ekrana yazımdan önce yansır; sayfa sunucudan okunduğu için yazım bitince tazelenir.
    void yazimSonucu('requests', t.id).then(() => Promise.all([
      istemci.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi }), istemci.invalidateQueries({ queryKey: ['satin-alma', 'talep-sureci', t.id] }),
    ]));
  }, [damga, t.id, istemci]);
  // Sayfanın kendi formu, onayı ya da işleme alma talebi değiştirince merkezin kaydı eskir; eski sürümle yazılan işlem reddedilir.
  const oncekiTalep = useRef(t);
  useEffect(() => {
    if (oncekiTalep.current === t) return;
    oncekiTalep.current = t;
    if (acik && S.ready) void yenile();
  }, [t, acik]);
  return { r, hazir };
}

const ISLEM = (anahtar: string, baslik: string, simge: SimgeAdi, tehlike = false): MenuOgesi =>
  ({ anahtar, baslik, simge, sec: () => { eylemCalistir(anahtar); }, ...(tehlike ? { ton: 'tehlike' as const } : {}) });

/** `kendiDuzenler`: başlıkta talep edenin Düzenle tuşu varsa menüde ikinci bir düzenleme olmaz. */
export function satinAlmaMenusu(r: PurchaseRequest, yazar: boolean, kendiDuzenler: boolean): MenuOgesi[] {
  return [
    ...(yazar && !kendiDuzenler ? [ISLEM('req-edit', 'Talebi düzenle', 'edit')] : []),
    ...(r.award ? [ISLEM('approval-form', 'Onay formunu göster', 'file')] : []),
    // Gruptaki başka talep sipariş edildiyse geri alma ikinci alım doğurabilir: tuş öne çıkmaz, uyarının altında menüde durur.
    ...(yazar && r.status === 'cancelled' && ikinciAlimUyarisi(r) ? [ISLEM('req-uncancel', 'İptali geri al', 'rotate')] : []),
    ...(yazar && r.status !== 'cancelled' && r.status !== 'received' ? [ISLEM('req-cancel', 'Talebi iptal et', 'x', true)] : []),
    ...(yazar && r.status === 'draft' ? [ISLEM('req-delete', 'Talebi sil', 'trash', true)] : []),
  ];
}

const talepBagi = (x: { id: string; no: string }) => <Link className="sa-tl-bag mono" to={`/satin-alma/talepler?talep=${encodeURIComponent(x.id)}`}>{x.no}</Link>;

// 2414 a: birleşik talepte kaynaklar ve "Ayır"; kaynak talepte birleşik talebe işaret. Ayırma teklif ve karar yokken sunucuda da açıktır.
function BirlesikBant({ r, yazar }: { r: PurchaseRequest; yazar: boolean }) {
  const [onayAcik, onayYaz] = useState(false);
  const [sunuluyor, sunuluyorYaz] = useState(false);
  const kaynaklar = r.kaynaklar ?? [];
  if (kaynaklar.length === 0) {
    return r.birlesme ? <Bant ton="bilgi" baslik="Birleştirildi">Bu talep {talepBagi(r.birlesme)} talebine birleştirildi; değişiklik birleşik talepte yapılır.</Bant> : null;
  }
  const neden = ayirmaNedeni(r);
  const ayir = () => {
    sunuluyorYaz(true);
    void backend.talepAyir(r.id).then((tamam) => {
      sunuluyorYaz(false);
      onayYaz(false);
      if (tamam) toast(`${r.no} ayrıldı; kaynak talepler kalemleriyle geri döndü.`);
    });
  };
  return (
    <>
      <Bant ton="bilgi" baslik="Birleşik talep"
        eylem={yazar ? <Dugme simge="rotate" disabled={neden !== null} {...(neden !== null ? { title: neden } : {})} onClick={() => { onayYaz(true); }}>Ayır</Dugme> : undefined}>
        Kaynak talepler: {kaynaklar.map((k) => k.no).join(', ')}.{yazar && neden !== null ? ` ${neden}` : ''}
      </Bant>
      <OnayPenceresi acik={onayAcik} baslik={`${r.no} ayrılsın mı`} onayMetni="Ayır" tehlikeli yukleniyor={sunuluyor} onayla={ayir} vazgec={() => { onayYaz(false); }}>
        <p>Bütün kaynak talepler ({kaynaklar.map((k) => k.no).join(', ')}) kalemleriyle geri döner; {r.no} iptal edilir.</p>
      </OnayPenceresi>
    </>
  );
}

function AyrilmaBandi({ r }: { r: PurchaseRequest }) {
  const a = r.ayrilma;
  if (!a || (!a.ayrildigi && a.ayrilanlar.length === 0)) return null;
  return (
    <Bant ton="bilgi" baslik="Ayrılan talep">
      {a.ayrildigi && <>Bu talep {talepBagi(a.ayrildigi)} talebinden ayrıldı. </>}
      {a.ayrilanlar.map((x) => <span key={x.id}>Kalan {x.kalemSayisi} kalem {talepBagi(x)} talebinde. </span>)}
    </Bant>
  );
}

function IptalBandi({ r, yazar }: { r: PurchaseRequest; yazar: boolean }): ReactNode {
  if (r.status !== 'cancelled') return null;
  const risk = ikinciAlimUyarisi(r);
  const neden = r.cancelReason ? `Neden: ${r.cancelReason}` : 'İptal nedeni yazılmamış.';
  if (risk) return <Bant ton="uyari" baslik="İptali geri almadan önce gruptaki alımı denetleyin">{neden} {risk}</Bant>;
  return (
    <Bant ton="bilgi" baslik="Talep iptal edildi"
      eylem={yazar ? <Dugme tur="birincil" simge="rotate" onClick={() => { eylemCalistir('req-uncancel'); }}>İptali geri al</Dugme> : undefined}>{neden}</Bant>
  );
}

export function SatinAlmaBantlari({ r, yazar }: { r: PurchaseRequest; yazar: boolean }) {
  return <><IptalBandi r={r} yazar={yazar} /><BirlesikBant r={r} yazar={yazar} /><AyrilmaBandi r={r} /></>;
}
