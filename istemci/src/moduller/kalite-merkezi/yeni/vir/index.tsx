import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { OnayPenceresi } from '../../../../ortak/arayuz/OnayPenceresi.tsx';
import { SayfaBasligi } from '../../../../ortak/arayuz/SayfaBasligi.tsx';
import type { Sutun } from '../../../../ortak/arayuz/Tablo.tsx';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { trd } from '../bicim.ts';
import { arsivlikMi } from '../arsiv.ts';
import { Damga, KayitListesi } from '../KayitListesi.tsx';
import { bugun, kilitliMi } from '../kurallar.ts';
import { useOnizleme } from '../Onizleme.tsx';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { YENI_KAYIT, type Vir } from '../tipler.ts';
import { useKmKomutu } from '../veri.ts';
import { VirBelgesi } from './VirBelgesi.tsx';
import { VirFormu } from './VirFormu.tsx';
import { bekleyenGun, durumTonu, enBuyukSapma, kararTonu, sapmaMetni, VIR_DURUMLARI, VIR_KAPALI, virSayisi } from './vir-kurallari.ts';
import '../ncr/ncr.css';
import { KilitNotu } from '../muayene/Kilit.tsx';

const CSV_SUTUNLARI: readonly (readonly [keyof Vir, string])[] = [
  ['no', 'VIR no'], ['tarih', 'Tarih'], ['po', 'Müşteri PO'], ['parcaNo', 'Parça no'], ['rev', 'Rev'], ['lot', 'Lot'], ['etkilenen', 'Etkilenen'],
  ['talep', 'Talep'], ['durum', 'Durum'], ['gonderim', 'Gönderim'], ['musteriKarari', 'Müşteri kararı'], ['musteriOnayTarihi', 'Onay tarihi'],
];

const DURUM_SUZGECI = [{ deger: 'açık', baslik: 'Kapalı olmayanlar' }, { deger: '', baslik: 'Tüm durumlar' }, ...VIR_DURUMLARI.map((d) => ({ deger: d, baslik: d }))];

type Form = { rec: Vir | null; on?: Record<string, unknown> };

// 4024: NCR'den müşteriye taviz (olduğu gibi kullan) ya da tamir onayı talebi. Liste NCR ve DÖF listeleriyle aynı düzendedir.
export function VirListesi({ veri, yetki, gecis, gecisTamam }: EkranOzellikleri) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const onizle = useOnizleme();
  const [form, formYaz] = useState<Form | null>(null);
  const [silinecek, silinecekYaz] = useState<Vir | null>(null);
  const simdi = bugun();

  const ac = (v: Vir) => {
    if (kilitliMi('vir', v)) { belge(v, <KilitNotu />); return; }
    formYaz({ rec: v });
  };
  const belge = (v: Vir, ust?: ReactNode) => onizle(`${v.no ?? ''} VIR`, `VIR_${v.no ?? ''}`, <VirBelgesi veri={veri} v={v} />, ust);

  useEffect(() => {
    if (!gecis?.ac) return;
    if (gecis.ac === YENI_KAYIT) { if (yetki.yaz) formYaz({ rec: null, on: gecis.on }); }
    else {
      const v = veri.vir.find((x) => x._id === gecis.ac);
      if (v) { if (yetki.yaz) ac(v); else belge(v); }
    }
    gecisTamam();
  // Geçiş bir kez işlenir.
  }, [gecis]);

  const satirlar = useMemo(() => [...veri.vir].sort((a, b) => (b.tarih ?? '').localeCompare(a.tarih ?? '')), [veri.vir]);

  const sil = async (v: Vir) => {
    silinecekYaz(null);
    try {
      await komut.sil('vir', v);
      bildir('tamam', 'Kayıt silindi');
    } catch (e) {
      bildir('hata', hataIletisi(e, 'Kayıt silinemedi.'));
    }
  };

  const csv = () => csvIndir('vir', CSV_SUTUNLARI.map(([, b]) => b), veri.vir.map((r) => CSV_SUTUNLARI.map(([k]) => {
    const x = r[k];
    return typeof x === 'number' || typeof x === 'string' ? x : null;
  })));

  const sutunlar: Sutun<Vir>[] = [
    { anahtar: 'no', baslik: 'VIR', kirilmaz: true, csv: false, hucre: (v) => <><span className="mono">{v.no}</span><span className="tc-km-iki">{trd(v.tarih)}</span></> },
    { anahtar: 'parca', baslik: 'Parça', csv: false, hucre: (v) => (
      <>{v.parcaNo}{v.rev ? ` rev ${v.rev}` : ''}<span className="tc-km-iki">{v.ncrRef ? veri.ncr.find((n) => n._id === v.ncrRef)?.no ?? '' : ''}{v.po ? ` / ${v.po}` : ''}</span></>
    ) },
    { anahtar: 'sapma', baslik: 'Sapma', kirilmaz: true, csv: false, hucre: (v) => (
      <><span className="mono">{sapmaMetni(enBuyukSapma(v), v.birim)}</span><span className="tc-km-iki">{v.etkilenen ?? '—'} adet</span></>
    ) },
    { anahtar: 'talep', baslik: 'Talep', csv: false, hucre: (v) => v.talep ?? '' },
    { anahtar: 'durum', baslik: 'Durum', csv: false, hucre: (v) => {
      const gun = bekleyenGun(v, simdi);
      return <><Damga ton={durumTonu(v.durum)}>{v.durum || 'Taslak'}</Damga>{gun !== null && <span className="tc-km-iki">{gun} gündür müşteride</span>}</>;
    } },
    { anahtar: 'karar', baslik: 'Müşteri kararı', csv: false, hucre: (v) => (v.musteriKarari ? <Damga ton={kararTonu(v.musteriKarari)}>{v.musteriKarari}</Damga> : '—') },
    { anahtar: 'islem', baslik: 'İşlem', csv: false, hucre: (v) => (
      <span className="tc-km3-eylemler" onClick={(o) => o.stopPropagation()} onKeyDown={(o) => o.stopPropagation()}>
        <Dugme simge="printer" onClick={() => belge(v)}>Belge</Dugme>
        {yetki.yaz && !kilitliMi('vir', v) && <Dugme simge="edit" onClick={() => ac(v)}>Düzenle</Dugme>}
        {yetki.silebilir('vir') && <Dugme tur="tehlike" simge="trash" onClick={() => silinecekYaz(v)}>Sil</Dugme>}
      </span>
    ) },
  ];

  return (
    <div className="tc-km3">
      <SayfaBasligi
        baslik="VIR (müşteri onayı)" simge="mail"
        alt="NCR'den müşteriye taviz (olduğu gibi kullan) ya da tamir onayı talebi; müşteri kararı NCR'nin MRB kararına yazılır."
        birincil={yetki.yaz ? { etiket: 'VIR hazırla', simge: 'plus', yap: () => formYaz({ rec: null }) } : undefined}
      />
      <KayitListesi<Vir>
        etiket="VIR"
        satirlar={satirlar}
        sutunlar={sutunlar}
        ara={(x) => [x.no, x.parcaNo, x.parcaAdi, x.lot, x.po, x.proje].join(' ')}
        aramaYeri="VIR, parça, lot veya PO ara"
        suzgec={{ etiket: 'Durum', secenekler: DURUM_SUZGECI, ilk: 'açık', uyar: (x, d) => (d === 'açık' ? x.durum !== VIR_KAPALI : (x.durum || 'Taslak') === d) }}
        arsivlik={(v) => arsivlikMi('vir', v)}
        ac={(v) => (yetki.yaz ? ac(v) : belge(v))}
        bos={veri.vir.length ? 'Filtreye uyan VIR yok. Arama veya durum filtresini değiştirin.' : 'Henüz VIR yok. Uygunsuzluklar listesinde NCR satırından "VIR hazırla" ile başlayın.'}
        sag={<Dugme simge="download" disabled={veri.vir.length === 0} onClick={csv}>CSV indir</Dugme>}
      />
      {form && <VirFormu key={form.rec?._id} veri={veri} yetki={yetki} rec={form.rec} on={form.on} kapat={() => formYaz(null)} />}
      <OnayPenceresi acik={silinecek !== null} baslik="Kaydı sil" tehlikeli onayMetni="Sil"
        onayla={() => { if (silinecek) void sil(silinecek); }} vazgec={() => silinecekYaz(null)}>
        <p><b>{silinecek?.no ?? ''}</b> kalıcı olarak silinecek. Bağlı NCR'deki karar değişmez.</p>
      </OnayPenceresi>
    </div>
  );
}

export const VirSayaci: KmSayaci = (veri) => virSayisi(veri.vir, bugun());
