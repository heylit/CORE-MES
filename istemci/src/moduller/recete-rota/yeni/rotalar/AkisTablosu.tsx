import { useState, type ReactNode } from 'react';
import { Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { sayi, miktar as miktarMetni } from '../bicim.ts';
import {
  operasyonKodu, adimBasligi, adimCarpani, adimDali, dalBilgileri, dalEtiketi, dalHatasi, disKontrolMu, kolaEkle, adimGuncelle, adimSuresi, adimSurukle, agacKur, fasonaCevir, fasonMu, fasonTuruAdi,
  islemSuresiBos, istasyonYaz, sirali, adimAdi, sureYaz, topluGuncelle, topluTasi, icerideMi, turKisa, yeniAdim, type Adim, type AdimEksigi, type Dugum, type Malzeme, type TopluDegisim,
} from './kurallar.ts';
import { bagMetni, fasonAdi, renkSinifi, SayiAlani, SecimAlani, type RotaEkrani, SURE_EN_COK, TERMIN_EN_COK_GUN } from './ortak.tsx';
import { SURUKLE_TURU, surukleAdim, surukleCoz, yereBirak } from './AkisSemasi.tsx';
import { HizliEkle } from './HizliEkle.tsx';
import { TopluCubuk } from './TopluCubuk.tsx';
import { yeniKimlik } from './useRotaDuzeni.ts';

// Akış tablosu: her rota ayrı tablodur, satır bir adımdır; alt montajlar önce, kök en sonda. İstasyon, firma, süre ve termin yerinde
// yazılır, Enter aynı sütunda alt satıra geçer. İşaretlenen adımlar birlikte değişir. Operasyon, makine, bağlılık ve malzeme ekleme
// düzenleme panelindedir; yazma şemayla ve panelle aynı yoldan (duzen.degistir) gider.

export type RotaEksikleri = readonly (AdimEksigi & { urunId: string })[];

interface Sira { id: string; miktar: number; tuketen: { urunId: string; adim: Adim } | null }

// Adım satırının boş yerine tıklamak adımı seçer (B-2482-1). Satırdaki düğme, alan, seçim ve sürükleme tutamağı kendi işini yapar;
// onlardan gelen tıklama satıra seçim olarak geçmez. Klavyede adım, başlıktaki OP düğmesiyle seçilir.
const IC_DENETIM = 'button, input, select, textarea, a, label, [draggable="true"], [role="button"]';
const icDenetimMi = (hedef: EventTarget): boolean => hedef instanceof Element && hedef.closest(IC_DENETIM) !== null;

// Rotalar alt montajdan köke sıralanır; her rotanın miktarı ağaçtaki bütün geçişlerinin toplamıdır.
function rotaSirasi(kok: Dugum, malzeme: (id: string) => Malzeme | undefined, rotaVar: (id: string) => boolean): Sira[] {
  const miktar = new Map<string, number>();
  const topla = (d: Dugum) => {
    miktar.set(d.id, (miktar.get(d.id) ?? 0) + d.miktar);
    for (const s of d.adimlar) for (const g of s.girenler) topla(g.dugum);
  };
  topla(kok);
  const sira: Sira[] = []; const gorulen = new Set<string>(); const tuketen = new Map<string, { urunId: string; adim: Adim }>();
  const gez = (d: Dugum) => {
    if (gorulen.has(d.id) || d.dongu) return;
    gorulen.add(d.id);
    for (const s of d.adimlar) {
      for (const g of s.girenler) {
        if (!rotaVar(g.x.itemId)) continue;
        if (!tuketen.has(g.x.itemId)) tuketen.set(g.x.itemId, { urunId: d.id, adim: s.a });
        gez(g.dugum);
      }
    }
    const m = malzeme(d.id);
    if (m && m.type !== 'ham') sira.push({ id: d.id, miktar: miktar.get(d.id) ?? d.miktar, tuketen: null });
  };
  gez(kok);
  return sira.map((s) => ({ ...s, tuketen: tuketen.get(s.id) ?? null }));
}

// Aynı sütunda komşu satırın kutusu; alanı olmayan (fason) satır atlanır.
function komsuyaGec(alan: HTMLInputElement, yon: -1 | 1): void {
  const hepsi = [...(alan.closest('table')?.querySelectorAll<HTMLInputElement>(`input[data-alan="${alan.dataset.alan ?? ''}"]`) ?? [])];
  const hedef = hepsi[hepsi.indexOf(alan) + yon];
  hedef?.focus();
  hedef?.select();
}

function RotaBolumu({ r, s, kokMu, sira, eksikler }: { r: RotaEkrani; s: Sira; kokMu: boolean; sira: Sira[]; eksikler: RotaEksikleri }) {
  const { h } = r.duzen;
  const { bildir } = useBildirim();
  const [ustunde, setUstunde] = useState<string | null>(null);
  const [isaretli, setIsaretli] = useState<ReadonlySet<string>>(new Set());
  const [sonIsaret, setSonIsaret] = useState<string | null>(null);
  const m = h.malzeme.get(s.id);
  if (!m) return null;
  const urunId = s.id;
  const q = s.miktar;
  const duzen = r.duzen.duzenlenebilir(urunId);
  const liste = sirali(r.duzen.adimlar(urunId));
  const V = r.duzen.gorulen(urunId);
  const sec = r.secim;
  const satirNo = (a: Adim) => r.duzen.satirKimligi(urunId, a.id);
  const yaz = (a: Adim, f: (x: Adim) => Adim, metin: string) => { r.duzen.degistir(urunId, (l) => adimGuncelle(l, a.id, f), metin); };
  const adimSec = (a: Adim) => { r.sec({ tur: 'adim', urunId, adimId: a.id, seq: a.seq, miktar: q }); };
  const tuketenKod = s.tuketen ? h.malzeme.get(s.tuketen.urunId)?.code ?? '?' : null;
  const birak = (hedef: Adim, v: string) => {
    r.surukleBitti();
    const c = surukleCoz(r.duzen, v);
    if (!c) return;
    if (c.tur === 'adim' && c.urunId === urunId && c.adimId !== hedef.id) {
      r.duzen.tasi(urunId, (l) => adimSurukle(l, c.adimId, hedef.id), 'Adım taşındı');
    } else if (c.tur === 'op') {
      const yeni = yeniAdim(h.op.get(c.opId), yeniKimlik());
      const l2 = kolaEkle(r.duzen.adimlar(urunId), hedef.id, yeni);
      if (r.duzen.degistir(urunId, () => l2, 'Adım eklendi')) {
        r.sec({ tur: 'adim', urunId, adimId: yeni.id, seq: l2.find((x) => x.id === yeni.id)?.seq ?? 0, miktar: q });
      }
    }
  };
  // Palet açılır; yeni adım seçili adımın ardına, seçim yoksa sona girer.
  const seciliAdim = sec?.tur === 'adim' && sec.urunId === urunId ? liste.find((x) => x.id === sec.adimId) : undefined;
  const ekleHedefi = seciliAdim ?? liste.at(-1);
  const hizliEkle = duzen && (
    <HizliEkle operasyonlar={[...h.op.values()]} hedef={ekleHedefi ? `${adimAdi(ekleHedefi)} ardına` : 'İlk adım olarak'}
      ekle={(yeni, op) => {
        const l2 = kolaEkle(liste, ekleHedefi?.id ?? null, yeni);
        if (!r.duzen.degistir(urunId, () => l2, `${op.abbr ?? op.code} adımı eklendi`)) return false;
        r.sec({ tur: 'adim', urunId, adimId: yeni.id, seq: l2.find((x) => x.id === yeni.id)?.seq ?? 0, miktar: q });
        return true;
      }} />
  );
  const ekleDugmesi = duzen && (
    <button type="button" className="tc-rr1-add" onClick={() => {
      if (ekleHedefi) adimSec(ekleHedefi); else r.sec({ tur: 'adimEkle', urunId, sonraId: null });
      r.paletAc();
    }}>
      <Simge ad="plus" boyut="k" /> Adım ekle{seciliAdim && seciliAdim !== liste.at(-1) ? ` (${adimAdi(seciliAdim)} ardına)` : ''}
    </button>
  );

  // İşaret satır kimliğiyle tutulur: silinen ya da başka revizyonda olmayan adım kendiliğinden düşer.
  const secilen = liste.filter((a) => isaretli.has(satirNo(a)));
  const secilenIdler = new Set(secilen.map((a) => a.id));
  const isaretle = (a: Adim, ac: boolean, aralik: boolean) => {
    const son = aralik ? liste.findIndex((x) => satirNo(x) === sonIsaret) : -1;
    const i = liste.indexOf(a);
    const y = new Set(isaretli);
    for (const x of son === -1 ? [a] : liste.slice(Math.min(i, son), Math.max(i, son) + 1)) { if (ac) y.add(satirNo(x)); else y.delete(satirNo(x)); }
    setSonIsaret(satirNo(a));
    setIsaretli(y);
  };
  const geriAl = { etiket: 'Geri al', yap: () => { r.duzen.geriAl(urunId, 'geri'); } };
  const topluYaz = (d: TopluDegisim): boolean => {
    const yazilan = secilen.filter(icerideMi).length;
    const atlanan = secilen.length - yazilan;
    if (yazilan === 0) { bildir('uyari', 'Seçilen adımlar atölye dışında yapılıyor; istasyon ve süre yazılmadı.'); return false; }
    if (!r.duzen.degistir(urunId, (l) => topluGuncelle(l, secilenIdler, d), `${String(yazilan)} adım birlikte değişti`)) {
      bildir('bilgi', 'Seçilen adımlarda bu değerler zaten yazılı.');
      return false;
    }
    bildir('tamam', `${String(yazilan)} adım değişti${atlanan > 0 ? `; atölye dışında yapılan ${String(atlanan)} adım atlandı` : ''}.`, { eylem: geriAl });
    return true;
  };
  const topluKaldir = () => {
    if (!r.duzen.adimlariSil(urunId, secilenIdler)) return;
    if (seciliAdim && secilenIdler.has(seciliAdim.id)) r.sec(null);
    bildir('bilgi', `${String(secilenIdler.size)} adım silindi.`, { eylem: geriAl });
  };

  // 2542 E, F: dalın çatal ve birleşme yeri ilk adımında yazar; dal kuralı ihlali düzenlerken satırında görünür (onaya göndermeyi beklemez).
  const dallar = dalBilgileri(liste);
  const dalHata = dalHatasi(liste);
  const firmalar = r.duzen.durum.fasonFirms ?? [];
  const satirlar = liste.map((a) => {
    const op = h.op.get(a.opId);
    const ist = a.stationId ? h.istasyon.get(a.stationId) : undefined;
    const fason = fasonMu(a);
    const disKontrol = disKontrolMu(a);
    const ad = adimAdi(a);
    // Dal adımı bir mamul için çarpan kadar parça işler (1257 a); sunucunun teorik süresiyle aynı.
    const t = adimSuresi(a, q * adimCarpani(a), ist, r.gunSaati(ist?.wcId ?? null));
    const secili = seciliAdim?.id === a.id;
    const istasyonlar = [...h.istasyon.values()].filter((x) => x.aktif || x.id === a.stationId);
    const eksik = eksikler.filter((x) => x.urunId === urunId && x.adimId === a.id);
    const eksikMetni = (x: AdimEksigi) => x.metin.slice(adimBasligi(a, r.duzen.opAdi).length + 2);
    const dal = dallar.find((x) => x.adimlar[0]?.id === a.id);
    const makine = a.machineId && !r.duzen.insanli(a.stationId) ? h.makineler(a.stationId).find((x) => x.id === a.machineId) : undefined;
    const sureAlani = (alan: 'setup' | 'proc' | 'chg', kisa: string, metin: string) => (
      <SayiAlani etiket={`${ad} ${kisa}`} kisa={kisa} alan={alan} gec={komsuyaGec} enCok={SURE_EN_COK} deger={a[alan]} kapali={!duzen}
        yerTutucu={alan === 'proc' && islemSuresiBos(a) ? 'gir' : undefined} yaz={(v) => { yaz(a, (x) => sureYaz(x, alan, v), metin); }} />
    );
    return (
      <tr key={satirNo(a)} data-adim={a.id} data-secili={secili || undefined} className={ustunde === a.id ? 'tc-rr1-birak' : undefined}
        onClick={(e) => { if (!icDenetimMi(e.target)) adimSec(a); }}
        onDoubleClick={(e) => { if (!icDenetimMi(e.target)) r.odakla({ urunId, adimId: a.id }); }}
        onDragOver={(e) => { if (duzen) { e.preventDefault(); setUstunde(a.id); } }}
        onDragLeave={() => { setUstunde(null); }}
        onDrop={(e) => { e.preventDefault(); setUstunde(null); if (duzen) birak(a, e.dataTransfer.getData(SURUKLE_TURU)); }}>
        {duzen && (
          <td className="tc-rr1-at-isaret">
            <label><input type="checkbox" aria-label={`${ad} işaretle`} checked={isaretli.has(satirNo(a))}
              onChange={(e) => { isaretle(a, e.target.checked, (e.nativeEvent as MouseEvent).shiftKey); }} /></label>
          </td>
        )}
        <td className="tc-rr1-at-op">
          <span className="tc-rr1-at-opic">
            {duzen && (
              <span className="tc-rr1-ftutamak" draggable title="Sürükleyerek taşı"
                onDragStart={(e) => { e.dataTransfer.setData(SURUKLE_TURU, surukleAdim(r.duzen, urunId, a.id)); e.dataTransfer.effectAllowed = 'move'; r.surukleBasla(); }}
                onDragEnd={r.surukleBitti}>
                <Simge ad="more" boyut="k" />
              </span>
            )}
            <button type="button" className={`tc-rr1-at-ad${secili ? ' tc-rr1-secili' : ''}`} aria-pressed={secili} aria-label={`${ad} ${op?.name ?? 'Operasyon seç'}`}
              title="Seç; ayrıntı için Enter, çift tık ya da Ayrıntı düğmesi" onClick={() => { adimSec(a); }}
              onDoubleClick={() => { r.odakla({ urunId, adimId: a.id }); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); adimSec(a); r.odakla({ urunId, adimId: a.id }); } }}>
              <span className="tc-rr1-at-no">{a.seq}</span>
              <span className={`tc-rr1-at-kod ${ist ? renkSinifi(ist.id) : 'tc-rr1-renk-yok'}`}>{operasyonKodu(liste, a, op) ?? '???'}</span>
              <span>{op?.name ?? 'Operasyon seç'}{fason && <small> · {fasonTuruAdi(a, op)}</small>}</span>
            </button>
            {secili && (
              <button type="button" className="tc-rr1-at-ayrinti" aria-label={`${ad} ayrıntısı`} title="Operasyon, makine, bağlılık ve malzeme" onClick={() => { r.odakla({ urunId, adimId: a.id }); }}>
                <span>Ayrıntı</span><Simge ad="chev-right" boyut="k" />
              </button>
            )}
          </span>
          {dal && <small className="tc-rr1-ipucu" data-parca="dal-etiketi">{dalEtiketi(dal)}</small>}
          {adimDali(a) !== null && !dal && <small className="tc-rr1-ipucu">Dal {adimDali(a)}</small>}
          {a.dep !== 'bagimli' && <small className="tc-rr1-ipucu">{bagMetni(a)}</small>}
          {dalHata && dalHata.adimId === a.id && <p className="tc-rr1-warnbox" role="alert" data-parca="dal-hatasi">{dalHata.ileti}</p>}
        </td>
        <td className="tc-rr1-at-yer">
          {fason ? (
            <SecimAlani etiket={`${ad} Fason firma`} kisa="Fason firma" alan="firma" deger={a.fasonId ?? ''} kapali={!duzen} bos="Fason firma seç…"
              secenekler={[...(a.fasonId && !firmalar.some((f) => f.id === a.fasonId) ? [{ deger: a.fasonId, baslik: fasonAdi(firmalar, a.fasonId) }] : []),
                ...firmalar.map((f) => ({ deger: f.id, baslik: fasonAdi(firmalar, f.id) }))]}
              yaz={(v) => { yaz(a, (x) => fasonaCevir(x, v || null, op, true), v ? 'Fason firma seçildi' : 'Fason firma kaldırıldı'); }} />
          ) : disKontrol ? <span className="tc-rr1-ipucu">Dış kontrol</span> : (
            <SecimAlani etiket={`${ad} İstasyon`} kisa="İstasyon" alan="istasyon" deger={a.stationId ?? ''} kapali={!duzen} bos="İstasyon seç…"
              secenekler={istasyonlar.map((x) => ({ deger: x.id, baslik: `${x.code} ${x.name}` }))}
              yaz={(v) => { yaz(a, (x) => istasyonYaz(x, v || null), 'İstasyon değişti'); }} />
          )}
          {makine && <small className="tc-rr1-ipucu">Makine: {makine.code}</small>}
        </td>
        {fason || disKontrol ? (
          <td className="tc-rr1-at-sayi tc-rr1-at-termin" colSpan={2}>
            <SayiAlani etiket={`${ad} ${fason ? 'Termin' : 'Bekleme'} gün`} kisa={fason ? 'Termin' : 'Bekleme'} alan="termin" gec={komsuyaGec} birim="gün" enCok={TERMIN_EN_COK_GUN} deger={a.terminGun} kapali={!duzen}
              yerTutucu="gir" yaz={(v) => { yaz(a, (x) => ({ ...x, terminGun: v === null || v <= 0 ? null : Math.round(v) }), fason ? 'Fason termini değişti' : 'Bekleme değişti'); }} />
          </td>
        ) : (
          <>
            <td className="tc-rr1-at-sayi">{sureAlani('setup', 'Hazırlık dk', 'Hazırlık süresi değişti')}</td>
            <td className="tc-rr1-at-sayi">{sureAlani('proc', 'İşlem dk', 'İşlem süresi değişti')}</td>
          </>
        )}
        <td className="tc-rr1-at-sayi tc-rr1-at-genis">{!fason && !disKontrol && sureAlani('chg', 'Değişim dk', 'Değişim süresi değişti')}</td>
        <td className="tc-rr1-at-genis tc-rr1-at-sure">{t ? `${sayi(Math.round((t.dk / 60) * 10) / 10)} sa` : ''}</td>
        <td className="tc-rr1-at-genis tc-rr1-at-malzeme">
          {a.ins.map((x, i) => {
            const gm = h.malzeme.get(x.itemId);
            if (!gm) return null;
            const toplam = q * (x.qty || 0) * (1 + (x.scrap || 0) / 100);
            return (
              <span key={`g${String(i)}`} className="tc-rr1-at-giren">
                <button type="button" className="tc-rr1-linkbtn" title={`${gm.name}${sira.some((y) => y.id === x.itemId) ? ', yukarıdaki rotadan' : ''}; bu siparişte toplam ${sayi(Math.round(toplam * 100) / 100)} ${gm.unit ?? ''}`}
                  onClick={() => { r.sec({ tur: 'giren', urunId, adimId: a.id, sira: i, nid: `${urunId}>${a.id}.${String(i)}`, miktar: toplam }); }}>{gm.code}</button>
                <SayiAlani etiket={`${gm.code} miktarı (1 ${m.unit ?? ''} başına)`} deger={x.qty} birim={gm.unit ?? ''} kapali={!duzen} pozitif
                  yaz={(v) => { yaz(a, (y) => ({ ...y, ins: y.ins.map((g, k) => (k === i ? { ...g, qty: v ?? g.qty } : g)) }), 'Giren miktarı değişti'); }} />
              </span>
            );
          })}
          {a.outs.map((o, i) => {
            const om = h.malzeme.get(o.itemId);
            return om && (
              <button key={`y${String(i)}`} type="button" className="tc-rr1-linkbtn" title={om.name}
                onClick={() => { r.sec({ tur: 'yan', urunId, adimId: a.id, sira: i, nid: `${urunId}>${a.id}.y${String(i)}`, miktar: q * (o.qty || 0) }); }}>
                yan ürün {om.code}, {sayi(o.qty)} {om.unit ?? ''}
              </button>
            );
          })}
        </td>
        <td className="tc-rr1-at-eksik">
          {eksik[0] && (
            <button type="button" className={`tc-rr1-at-eksikd${eksik[0].alan === 'talimat' ? ' tc-rr1-at-hafif' : ''}`} title={eksik.map(eksikMetni).join(', ')}
              aria-label={`${ad} eksik: ${eksik.map(eksikMetni).join(', ')}`} onClick={() => { const e = eksik[0]; if (e) r.eksigeGit(urunId, a.id, e.alan); }}>
              {eksikMetni(eksik[0])}{eksik.length > 1 && ` +${String(eksik.length - 1)}`}
            </button>
          )}
        </td>
      </tr>
    );
  });

  return (
    <section className={`tc-rr1-ftab${kokMu ? ' tc-rr1-ftab-kok' : ''}`} aria-label={`${m.code} rotası`}>
      <div className="tc-rr1-ftab-hd">
        <span className={`tc-rr1-slot tc-rr1-slot-${m.type}`}>{turKisa(m.type)}</span>
        <b>{m.code} {m.name}</b>
        {V && <span className={`tc-rr1-rvchip tc-rr1-rv-${V.status}`}>Rev {V.no}</span>}
        <span className="tc-rr1-ipucu">{miktarMetni(q, m.unit)}{tuketenKod !== null ? `, ${tuketenKod} için alt montaj` : ', ana ürün'}</span>
      </div>
      {dalHata && dalHata.adimId === null && <p className="tc-rr1-warnbox" role="alert" data-parca="dal-hatasi">{dalHata.ileti}</p>}
      {duzen && secilen.length > 0 && (
        <TopluCubuk sayi={secilen.length} istasyonlar={[...h.istasyon.values()].filter((x) => x.aktif)} uygula={topluYaz}
          tasi={(yon) => { r.duzen.tasi(urunId, (l) => topluTasi(l, secilenIdler, yon), `${String(secilen.length)} adım taşındı`); }}
          ilkte={secilen.every((a, i) => liste[i] === a)} sonda={secilen.every((a, i) => liste[liste.length - secilen.length + i] === a)}
          sil={topluKaldir} birak={() => { setIsaretli(new Set()); }} />
      )}
      {liste.length > 0 ? (
        <table className="tc-rr1-at">
          <thead>
            <tr>
              {duzen && (
                <th scope="col" className="tc-rr1-at-isaret">
                  <label><input type="checkbox" aria-label="Bütün adımları işaretle" checked={secilen.length === liste.length}
                    onChange={(e) => { setIsaretli(new Set(e.target.checked ? liste.map(satirNo) : [])); }} /></label>
                </th>
              )}
              <th scope="col">Operasyon</th><th scope="col">İstasyon / firma</th>
              <th scope="col" className="tc-rr1-at-sayi">Hazırlık dk</th><th scope="col" className="tc-rr1-at-sayi">İşlem dk</th>
              <th scope="col" className="tc-rr1-at-sayi tc-rr1-at-genis">Değişim dk</th><th scope="col" className="tc-rr1-at-genis tc-rr1-at-sure">Süre</th>
              <th scope="col" className="tc-rr1-at-genis">Malzeme</th><th scope="col">Eksik</th>
            </tr>
          </thead>
          <tbody>{satirlar}</tbody>
        </table>
      ) : (
        <div className={`tc-rr1-at-bos${ustunde === '' ? ' tc-rr1-birak' : ''}`}
          onDragOver={(e) => { if (duzen) { e.preventDefault(); setUstunde(''); } }} onDragLeave={() => { setUstunde(null); }}
          onDrop={(e) => { e.preventDefault(); setUstunde(null); if (duzen) yereBirak(r, urunId, null, e.dataTransfer.getData(SURUKLE_TURU), q); }}>
          <p className="tc-rr1-ipucu">Rota yok.{duzen ? ' Paletten operasyonu buraya sürükle ya da dokun.' : ''}</p>
        </div>
      )}
      {duzen && <div className="tc-rr1-ekle-satiri">{hizliEkle}{ekleDugmesi}
        <button type="button" className="tc-rr1-add" onClick={() => { r.urundenAc(urunId); }}><Simge ad="layers" boyut="k" /> Şablon ya da üründen ekle</button></div>}
    </section>
  );
}

// urunler şemanın rota listesidir; ilki kök üründür.
export function AkisTablosu({ r, urunler, miktar, cop, eksikler }: { r: RotaEkrani; urunler: readonly string[]; miktar: number; cop: ReactNode; eksikler: RotaEksikleri }) {
  const dz = r.duzen;
  const kok = urunler[0];
  if (kok === undefined) return null;
  const agac = agacKur(kok, miktar, dz.adimlar, (id) => dz.h.malzeme.get(id));
  const sira = rotaSirasi(agac, (id) => dz.h.malzeme.get(id), (id) => dz.adimlar(id).length > 0 || dz.revler(id).some((x) => x.status === 'taslak' || x.status === 'onay'));
  return (
    <div className="tc-rr1-rtab-wrap">
      {cop}
      {sira.map((s, i) => {
        const sonraki = i < sira.length - 1;
        return [
          <RotaBolumu key={s.id} r={r} s={s} kokMu={s.id === kok} sira={sira} eksikler={eksikler} />,
          sonraki && (
            <div key={`l${s.id}`} className="tc-rr1-ftlink">
              ↓ {dz.h.malzeme.get(s.id)?.code ?? '?'}{s.tuketen ? ` ${dz.h.malzeme.get(s.tuketen.urunId)?.code ?? '?'} akışına girer` : ''}
            </div>
          ),
        ];
      })}
    </div>
  );
}
