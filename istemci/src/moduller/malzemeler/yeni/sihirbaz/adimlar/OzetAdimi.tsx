import { Dugme } from '../../../../../ortak/arayuz/index.ts';
import * as K from '../../kurallar/index.ts';
import { useSihirbaz } from '../baglam.ts';
import { ResimAlani } from '../../ortak/ResimAlani.tsx';
import { FoyGorunumu } from '../FoyGorunumu.tsx';
import { OnayRozeti } from '../OnayRozeti.tsx';
import { BagDugmesi, Kutu, MetinAlani, Tamam, Uyari, Yardim } from '../parcalar.tsx';
import { VaryantTablosu } from './FormAdimi.tsx';
import { KesitBlogu } from '../../olcu-modeli/OlcuModeli.tsx';

function KayitBandi({ metin }: { metin: string }) {
  const { git, sifirla } = useSihirbaz();
  return (
    <Tamam>
      <span className="tc-my-tamam-metin">{metin}</span>
      <Dugme simge="list" onClick={() => { git.katalog(); }}>Kataloğu aç</Dugme>
      <Dugme simge="plus" onClick={sifirla}>Yeni malzeme</Dugme>
    </Tamam>
  );
}

// Prototipte `dupBoxHTML`: aynı kart varsa yeni kart ancak gerekçeyle kaydedilir (sunucu gerekçe >= 10 ister).
// 1879: türde çakışma alanı seçiliyse ve bu kartta biri boşsa kart o kuralla denetlenmez; sessiz geçmesin diye söylenir.
function DenetimsizKutusu() {
  const { taslak: d, b } = useSihirbaz();
  const bos = K.cakismaBosAlanlari(d, b);
  if (!bos.length) return null;
  return (
    <Uyari kimlik="tc-my-cakisma-bos">
      Bu kart çakışma kontrolünden geçmiyor: türün çakışma kuralındaki {bos.join(', ')} boş. Aynı kart katalogda olsa da uyarı ve engel çıkmaz.
    </Uyari>
  );
}

export function MukerrerKutusu() {
  const { taslak: d, b, degistir, kartiAc } = useSihirbaz();
  const l = K.benzerKartlar(d, undefined, b);
  if (!l.length) return <DenetimsizKutusu />;
  const ayni = l.some((r) => r.seviye === 'ayni');
  return (
    <>
    <DenetimsizKutusu />
    <Uyari ton={ayni ? 'uyumsuz' : 'dikkat'} kimlik="tc-my-mukerrer">
      <b>{ayni ? 'Bu kart katalogda zaten var gibi görünüyor' : 'Benzer kartlar var'}</b>
      <ul>
        {l.slice(0, 6).map((r) => (
          <li key={r.x.id}>
            <BagDugmesi tikla={() => { kartiAc(String(r.x.id)); }}>{r.x.com.kod}</BagDugmesi> {r.x.com.ad} <OnayRozeti x={r.x} />
            <br /><small>{r.neden}</small>
          </li>
        ))}
      </ul>
      {ayni && !d.id && (
        <>
          <label className="tc-my-isaret">
            <input type="checkbox" checked={!!d._dupOk} onChange={(e) => { const v = e.target.checked; degistir((t) => { t._dupOk = v; }); }} />
            <span>Bu farklı bir malzeme; yine de yeni kart olarak kaydet</span>
          </label>
          {d._dupOk && (
            <MetinAlani
              etiket="Gerekçe (zorunlu)" deger={d._dupNeden ?? ''} genis kimlik="tc-my-mukerrer-neden"
              ipucu="ör. Farklı tedarikçi spesifikasyonu, müşteriye özel kart" yaz={(v) => { degistir((t) => { t._dupNeden = String(v); }); }}
            />
          )}
        </>
      )}
    </Uyari>
    </>
  );
}

// Prototipte `acBoxHTML`: açıklamalar seçimlerden türetilir; elle yazılan "Otomatiğe dön" ile geri alınır.
function AciklamaKutusu() {
  const { taslak: d, b, degistir } = useSihirbaz();
  const L = b.genel.acUzunluk || 50;
  return (
    <Kutu baslik="Açıklama 1, 2, 3" sinif="tc-my-aciklama">
      <Yardim>
        Seçimlerinden türetildi; stok kartının açıklama alanlarına aktarılır. En fazla {L} karakter{b.genel.acBuyuk ? ', büyük harf' : ''}; sığmayan ifadeler kısaltılır. Uzunluk ve harf ayarı Ayarlar'da.
      </Yardim>
      {[0, 1, 2].map((i) => {
        const v = K.finalAc(d, i, b);
        const elle = !!d.acManual?.[i];
        return (
          <MetinAlani
            key={i} etiket={`Açıklama ${String(i + 1)}`} deger={v} enCok={L} genis
            yaz={(x) => {
              degistir((t) => {
                t.com[`ac${String(i + 1)}` as 'ac1'] = String(x);
                const m = [...(t.acManual ?? [false, false, false])];
                m[i] = true;
                t.acManual = m;
              });
            }}
            sonEk={(
              <>
                <span className="tc-my-birim tc-my-sayac">{v.length}/{L}</span>
                <Dugme
                  className="tc-my-otomatik"
                  onClick={() => { degistir((t) => { const m = [...(t.acManual ?? [false, false, false])]; m[i] = false; t.acManual = m; }); }}
                >{elle ? 'Otomatiğe dön' : 'Otomatik'}
                </Dugme>
              </>
            )}
          />
        );
      })}
      <Sigmayanlar />
    </Kutu>
  );
}

// 3476-2: uzunluk sınırına sığmadığı için otomatik satırdan düşen seçimler söylenir; kalıp ayarlardan değiştirilir.
function Sigmayanlar() {
  const { taslak: d, b } = useSihirbaz();
  const s = K.aciklamaSigmayan(d, b).map((l, i) => ({ i, l })).filter((x) => x.l.length);
  if (!s.length) return null;
  return (
    <Uyari kimlik="tc-my-sigmayan">
      <b>Açıklamaya sığmayan seçimler</b>
      <ul>{s.map((x) => <li key={x.i}>Açıklama {String(x.i + 1)}: {x.l.join(', ')}</li>)}</ul>
      Sırayı ve içeriği Malzeme ayarları &gt; Ad, açıklama ve zorunlu alanlar bölümündeki açıklama kalıbıyla değiştirebilir ya da satırı elle yazabilirsin. Tam teknik tanım föyün başında kesilmeden durur.
    </Uyari>
  );
}

// Onaylı kartta yazanın değişikliği talep olarak bekler, kart değişmez; bant bunu "kaydedildi" diye söylemez.
function kayitMetni(talep: boolean, durum: ReturnType<typeof K.onayDurum>, eksik: readonly { ad: string }[], b: K.KuralBaglami): string {
  if (talep) return 'Değişiklik talebi onaya gönderildi; kart onaylanana kadar mevcut hâliyle kullanımda.';
  if (durum === 'taslak') {
    const doldur = eksik.length > 0 ? ` ${b.genel.onayAkisi ? 'Onaya göndermek' : 'Aktifleştirmek'} için doldur: ${eksik.map((e) => e.ad).join(', ')}.` : '';
    return `Taslak olarak kaydedildi; onaya gönderilmedi.${doldur}`;
  }
  return durum === 'onayda' ? 'Kataloğa kaydedildi; onaya gönderildi.' : 'Kataloğa kaydedildi.';
}

// Son adım (prototipte `s6` ve `gOzetHTML`).
export function OzetAdimi() {
  const { taslak: d, b, yetki, secim, adimaGec, kartlar, tekSayfa } = useSihirbaz();
  const genel = K.isGen(d, b);
  const kaydedildi = !!secim.sonKayit && secim.sonKayit === d.id;
  const varyantlar = genel ? [] : K.variantList(d, b);
  const sorunlar = K.compatIssues(d, b);
  const g = K.grade(d, b);
  return (
    <>
      {kaydedildi && <KayitBandi metin={kayitMetni(d.talepGonderildi !== undefined, K.onayDurum(d, b), K.onayEksikleri(d, b), b)} />}
      {/* Yeni kartın no'su kayıtla doğar: resim, PDF ve 3B model kayıttan hemen sonra buradan eklenir. */}
      {kaydedildi && <ResimAlani tur={d.tur} no={kartlar.find((k) => k.kimlik === d.id)?.no} />}
      {!yetki.yaz && !tekSayfa && <p className="tc-my-hata">Bu katalogda değişiklik yapma iznin yok.</p>}
      {!tekSayfa && (genel ? !kaydedildi : !varyantlar.length && !kaydedildi) && <MukerrerKutusu />}
      {!genel && secim.cokluKayit && !d.id && (
        <KayitBandi metin={`${String(secim.cokluKayit.ok)} varyant kaydedildi${secim.cokluKayit.skip ? `, ${String(secim.cokluKayit.skip)} atlandı` : ''}.`} />
      )}
      {varyantlar.length > 0 && !d.id && (
        <Kutu baslik="Kaydedilecek varyantlar">
          <Yardim>Aşağıdaki föy ortak özellikleri gösterir; kod, ad ve ağırlık her varyantta ölçüye göre oluşur.</Yardim>
          <VaryantTablosu />
        </Kutu>
      )}
      {sorunlar.length ? !tekSayfa && (
        <Uyari ton={sorunlar.some((i) => i.s === 'no') ? 'uyumsuz' : 'dikkat'}>
          <b>{genel ? 'Kontrol' : 'Uyumluluk kontrolü'}: {sorunlar.length} not</b>
          <ul>
            {sorunlar.map((i) => (
              <li key={`${i.t}|${i.m}`}><b>{i.t}</b>: {i.m} <BagDugmesi tikla={() => { adimaGec(i.step); }}>Düzelt</BagDugmesi></li>
            ))}
          </ul>
        </Uyari>
      ) : K.onayEksikleri(d, b).length === 0 && (
        <Tamam>{genel ? 'Kart eksiksiz görünüyor.' : `Form, ölçü ve işlem seçimleri ${g?.ad ?? ''} ile uyumlu.`}</Tamam>
      )}
      <AciklamaKutusu />
      {/* 4520 a: genişte föy solda, kesit çizimi sağda; çizimi olmayan kartta föy tam genişliktedir (CSS :has). */}
      <div className="tc-my-ozet-izgara">
        <div className="tc-my-ozet-foy"><FoyGorunumu d={d} /></div>
        {!genel && <aside className="tc-my-ozet-cizim" aria-label="Kesit çizimi"><KesitBlogu /></aside>}
      </div>
    </>
  );
}
