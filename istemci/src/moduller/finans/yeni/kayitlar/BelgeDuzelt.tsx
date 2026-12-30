import { useRef, useState } from 'react';
import { yenidenDenenebilirMi } from '../../../../ortak/veri/istek-kimligi.ts';
import { DurumKutusu, Dugme, FormKarti, FormPenceresi, Girdi, Pencere, Secim, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useAcilisKaydi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { EslemeBaglantisi } from '../../fatura-esleme/EslemeBaglantisi.tsx';
import { tl, YOK } from '../bicim.ts';
import { ButceAlanlari } from '../ButceAlanlari.tsx';
import { KAT_KOD, type Belge, type Odeme } from '../donustur.ts';
import { useFinansKomutu, type FinansVerisi, type FinansYetkisi } from '../veri.ts';
import { degisenler, duzeltOzeti, kdvNotu } from './duzelt-ozeti.ts';
import {
  belgeIptalKomutu, butceVar, iptalUyarisi, cariIpucu, cariOnerileri, duzeltHatalari, duzeltIlkDegerleri, duzeltKomutu, kategoriSecenekleri, kdvKilitli, kdvSecenekleri, NEDEN_EN_AZ, NEDEN_EN_COK, NO_EN_COK, noKilidi, noVar, odemeIptalKomutu,
  tutarKilitli, type DuzeltDegerleri,
} from './kurallar-duzelt.ts';

// Satıra tıklanınca açılan "Kaydı düzenle" penceresi (prototipte tx çekmecesi). Yalnız belge satırı ve finans.yaz ile form açılır;
// avans ya da ödeme satırı düzenleme formu açmaz (Soru 844/4). İptal finans.iptal ister; asıl denetim uçtadır.

const SUNUCU_ALANLARI: Record<string, keyof DuzeltDegerleri> = {
  belgeNo: 'no', belgeTarihi: 'date', vade: 'due', tutar: 'amount', aciklama: 'desc', firmaId: 'party', kategori: 'cat', kdvOrani: 'kdv', butceBirimNo: 'birim', butceKalemi: 'kalem',
};

export function KayitPenceresi({ txId, finans, yetki, kapat }: { txId: string; finans: FinansVerisi; yetki: FinansYetkisi; kapat: () => void }) {
  const t = finans.motor.durum.tx.find((x) => x.id === txId);
  const belge = t?._belgeId !== undefined ? finans.V.belgeById.get(t._belgeId) : undefined;
  const odeme = t?._odemeId !== undefined ? finans.V.odemeById.get(t._odemeId) : undefined;
  if (belge && yetki.yaz) return <BelgeDuzelt belge={belge} finans={finans} yetki={yetki} kapat={kapat} />;
  return <KayitAyrintisi belge={belge} odeme={odeme} yetki={yetki} kapat={kapat} />;
}

// Satır içi iki adımlı iptal: "İptal et" düğmesi neden sorusuna ve "İptali onayla"ya döner. Neden, Kayıtlar'ın "İptal edilen" süzgecinde görünür.
function IptalDugmesi({ komutKur, kapat, uyari = null, surerken }: {
  komutKur: (neden: string) => ReturnType<typeof belgeIptalKomutu>; kapat: () => void; uyari?: string | null;
  // İptal giderken içinde durduğu form kaydetmez.
  surerken?: (suruyor: boolean) => void;
}) {
  const [soruyor, soruyorYaz] = useState(false);
  const [neden, nedenYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const komut = useFinansKomutu();
  const { bildir } = useBildirim();
  // Çift Enter ya da çift dokunuş ikinci isteği göndermez.
  const gidiyor = useRef(false);
  const iptalEt = () => {
    if (gidiyor.current) return;
    if (neden.trim().length < NEDEN_EN_AZ) { hataYaz(`İptal nedeni en az ${String(NEDEN_EN_AZ)} karakter.`); return; }
    const k = komutKur(neden.trim());
    gidiyor.current = true;
    surerken?.(true);
    komut.mutate({ komutlar: [k] }, {
      onSuccess: () => { bildir('tamam', k.basari); kapat(); },
      onError: (h) => { soruyorYaz(false); bildir('hata', hataIletisi(h, 'İptal edilemedi.')); },
      onSettled: () => { gidiyor.current = false; surerken?.(false); },
    });
  };
  return soruyor
    ? (
      <div className="tc-fk-iptal">
        {uyari && <p className="tc-fk-not" data-ton="uyari">{uyari}</p>}
        <Girdi etiket="İptal nedeni" value={neden} maxLength={NEDEN_EN_COK} autoComplete="off" autoFocus hata={hata ?? undefined} onChange={(o) => { nedenYaz(o.target.value); hataYaz(null); }}
          onKeyDown={(o) => { if (o.key === 'Enter') { o.preventDefault(); o.stopPropagation(); if (!o.repeat) iptalEt(); } }} />
        <Dugme tur="tehlike" yukleniyor={komut.isPending} onClick={iptalEt}>İptali onayla</Dugme>
      </div>
    )
    : <Dugme simge="x" onClick={() => soruyorYaz(true)}>İptal et</Dugme>;
}

// `yeniNo`: numarasız belgeye Logo'daki fatura no'su önerilir; kişi kaydeder.
export function BelgeDuzelt({ belge, finans, yetki, kapat, yeniNo }: { belge: Belge; finans: FinansVerisi; yetki: FinansYetkisi; kapat: () => void; yeniNo?: string }) {
  const { V, motor } = finans;
  const komut = useFinansKomutu();
  const { bildir } = useBildirim();
  const { kayit: b, yeni, al } = useAcilisKaydi(belge);
  const degerleri = (k: Belge) => { const x = duzeltIlkDegerleri(V, k); return yeniNo !== undefined && x.no === '' && noKilidi(k) === null ? { ...x, no: yeniNo } : x; };
  const [ilk, ilkYaz] = useState(() => degerleri(b));
  const form = useForm<DuzeltDegerleri, string>({
    ilk,
    hataIletisi: 'Belge düzeltilemedi.',
    alanEsle: (alan) => SUNUCU_ALANLARI[alan.split('.')[0] ?? ''] ?? null,
    dogrula: (d) => duzeltHatalari(V, b, d),
    kaydet: async (d) => {
      const s = duzeltKomutu(V, b, d);
      if ('hata' in s) throw new Error(s.hata);
      try {
        await komut.mutateAsync({ komutlar: [s.komut] });
      } catch (e) {
        if (!yenidenDenenebilirMi(e)) throw e;
        throw new ApiHatasi(0, { kod: 'SUNUCU', mesaj: 'Cevap gelmedi; değişiklik yazılmış olabilir. Yeniden kaydedin: yazıldıysa "Kaydı yenile" çıkar.' });
      }
      return s.komut.basari;
    },
    basarili: (ileti) => { bildir('tamam', ileti); kapat(); },
  });
  const d = form.degerler;
  const yenile = (k: Belge) => { const x = degerleri(k); al(k); ilkYaz(x); form.sifirla(x); };
  // İptal ile kaydetme aynı anda gitmez: ikisi de belgenin aynı sürümünü değiştirir.
  const [iptalSuruyor, iptalSuruyorYaz] = useState(false);
  const iptalGidiyor = useRef(false);
  const surerken = (x: boolean) => { iptalGidiyor.current = x; iptalSuruyorYaz(x); };
  const korunan = { ...form, gonderiliyor: form.gonderiliyor || iptalSuruyor, gonder: (o?: { preventDefault: () => void }) => { if (!iptalGidiyor.current) form.gonder(o); } };
  const ipucu = cariIpucu(motor, b.yon, d.party);
  const gelir = b.yon === 'gelir';
  const noKilitli = noKilidi(b);
  const kdv = kdvNotu(b, d);

  return (
    <FormPenceresi acik kapat={kapat} baslik="Kaydı düzenle" form={korunan} kaydetMetni="Kaydet" {...(yeni ? { yenile: () => { yenile(yeni); } } : {})}
      ozetli={{ simge: 'edit', yanda: true, ...duzeltOzeti(b, duzeltIlkDegerleri(V, b), d, duzeltHatalari(V, b, d)) }}>
      <FormKarti simge="file" baslik={gelir ? 'Gelir (satış)' : 'Gider (alış / ödeme)'}>
        <div className="tc-ozf-alanlar tc-fk-duzelt">
          {noVar(b) && (
            <div data-git="no"><Girdi etiket="Fatura no" maxLength={NO_EN_COK} placeholder="İsteğe bağlı" disabled={noKilitli !== null} {...(noKilitli !== null ? { ipucu: noKilitli } : yeniNo !== undefined ? { ipucu: 'Logo\'daki numara; kaydedince yazılır.' } : {})} {...form.alan('no')} /></div>
          )}
          <div data-yarim="" data-git="date"><Girdi etiket="Belge tarihi" type="date" required {...form.alan('date')} /></div>
          <div data-yarim="" data-git="due"><Girdi etiket="Vade tarihi" type="date" {...form.alan('due')} /></div>
          <div><Secim etiket="Kategori" secenekler={kategoriSecenekleri(b).map((k) => ({ deger: k, baslik: k }))} {...form.alan('cat')} /></div>
          {b.firmaId !== null && (
            <div data-git="party">
              <Girdi
                etiket={gelir ? 'Müşteri' : 'Tedarikçi / alıcı'} required list="tc-fk-cariler" autoComplete="off" placeholder="Cari adı" {...form.alan('party')}
              />
              <datalist id="tc-fk-cariler">{cariOnerileri(motor.durum.tx, b.yon).map((e) => <option key={e} value={e} />)}</datalist>
              {ipucu && <p className="tc-fk-not" data-ton={ipucu.ton ?? undefined}>{ipucu.metin}</p>}
            </div>
          )}
          {butceVar(b) && <ButceAlanlari kategori={KAT_KOD[d.cat] ?? b.kategori} birim={d.birim} kalem={d.kalem} degis={form.degistir} hata={form.hata} />}
          <div data-yarim="" data-git="amount">
            <Girdi
              etiket={`Tutar (KDV hariç${b.paraBirimi !== 'TRY' ? `, ${b.paraBirimi}` : ''})`} inputMode="decimal" autoComplete="off" required
              disabled={tutarKilitli(b)} {...(tutarKilitli(b) ? { ipucu: 'Döviz belgesinde tutar ve kur değişmez; yanlışsa belgeyi iptal edip yeniden girin.' } : {})}
              {...form.alan('amount')}
            />
            {kdv !== null && <p className="tc-fk-not tc-fk-kdv">{kdv}</p>}
          </div>
          <div data-yarim="">
            <Secim
              etiket="KDV oranı" disabled={kdvKilitli(b)} secenekler={kdvSecenekleri(b).map((k) => ({ deger: String(k), baslik: k ? `%${k}` : 'KDV yok' }))}
              {...(kdvKilitli(b) ? { ipucu: `Tevkifatlı belge (${b.tevkifatPay}/${b.tevkifatPayda}); KDV oranı değişmez.` } : {})}
              {...form.alan('kdv')}
            />
          </div>
          <div data-tam=""><Girdi etiket="Açıklama" placeholder="Not" {...form.alan('desc')} /></div>
          <div data-tam="" className="tc-fk-dugmeler">
            <EslemeBaglantisi belge={b} kaydedilmemis={degisenler(b, ilk, d).length > 0} />
            {yetki.iptal && <IptalDugmesi komutKur={(neden) => belgeIptalKomutu(b, neden)} kapat={kapat} uyari={iptalUyarisi(b)} surerken={surerken} />}
          </div>
        </div>
      </FormKarti>
    </FormPenceresi>
  );
}

// Düzenlenemeyen satır (avans ya da ödeme) ya da yazma yetkisi olmayan kullanıcı: bilgi ve (iptal eylemi varsa) iptal.
function KayitAyrintisi({ belge, odeme, yetki, kapat }: { belge: Belge | undefined; odeme: Odeme | undefined; yetki: FinansYetkisi; kapat: () => void }) {
  const iptal = yetki.iptal && (belge || odeme);
  return (
    <Pencere acik kapat={kapat} baslik="Kayıt" tur="yan" alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      <div className="tc-fk-form">
        {!belge && !odeme && <DurumKutusu durum="bos" mesaj="Kayıt bulunamadı." />}
        {odeme && (
          <>
            <p className="tc-fk-not">Bu kayıt düzeltilemez (avans ya da ödeme kaydı).</p>
            <p>{odeme.yon === 'gelir' ? 'Faturaya dağıtılmamış tahsilat' : 'Faturaya dağıtılmamış ödeme'}: <b>{tl(Number(odeme.kalan) * Number(odeme.kur))}</b></p>
            <p className="tc-fk-not">Faturaya düşmek için "Avansı faturaya mahsup et" olayını kullanın.</p>
          </>
        )}
        {belge && !yetki.yaz && <p className="tc-fk-not">Düzeltme yetkiniz yok. Belge no: {belge.belgeNo ?? YOK}</p>}
        {belge && <EslemeBaglantisi belge={belge} />}
        {iptal && (
          <div className="tc-fk-dugmeler">
            <IptalDugmesi komutKur={(neden) => (belge ? belgeIptalKomutu(belge, neden) : odemeIptalKomutu(odeme!, neden))} kapat={kapat} uyari={belge ? iptalUyarisi(belge) : null} />
          </div>
        )}
      </div>
    </Pencere>
  );
}
