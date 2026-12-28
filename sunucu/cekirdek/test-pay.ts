import type { Db } from './db.ts';

// 5247: parça sahibi kaydı bütün testlerde açıktır ve her testin bıraktığı durumda denetlenir. Kayıt hiçbir sonucu değiştirmediği için yanlış yazılan pay
// başka türlü görünmezdi. Bakiyeyi, hareketi ya da payı tabloya elle yazan test dosyası `elleStok` ile açılır.
export const payKaydiniAc = async (db: Db): Promise<void> => { await db.sorgu('SELECT stok_pay_durum(true)'); };

// Uygulama tablonun sahibiyle bağlanmaz: sahibin oturumundan gelen yazma testin elle yazmasıdır. Kayıt onu göremez; farkı burada toplanır, denetim o kadarını
// hesaba katar. Gece açılışı o anki stoku olduğu gibi aldığı için öncesindeki farklar düşer; ilk hareketin açtığı kayıt boş başlar, farklar kalır.
export const elleYazilaniIzle = async (sahip: Db): Promise<void> => {
  if ((await sahip.tek<{ var: boolean }>("SELECT to_regclass('stok_pay') IS NOT NULL AS var"))?.var !== true) return;
  const ben = (await sahip.tek<{ ad: string }>('SELECT session_user AS ad'))!.ad;
  await sahip.sorgu(`CREATE TABLE test_elle_yazilan (malzeme_id integer, konum_id int, parti_id bigint, statu_id int, kalite_durumu text, sahip int,
    stok numeric NOT NULL DEFAULT 0, pay numeric NOT NULL DEFAULT 0, hareket numeric NOT NULL DEFAULT 0)`);
  const yaz = (r: 'NEW' | 'OLD', isaret: '' | '-', tur: 'stok' | 'pay'): string => `INSERT INTO test_elle_yazilan (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, sahip, ${tur})
      VALUES (${r}.malzeme_id, ${r}.konum_id, ${r}.parti_id, ${r}.statu_id, ${r}.kalite_durumu, ${tur === 'pay' ? `${r}.uretim_emri_id` : 'NULL'}, ${isaret}${r}.miktar);`;
  const hareket = (r: 'NEW' | 'OLD', isaret: 1 | -1, tur: 'stok' | 'hareket'): string => `INSERT INTO test_elle_yazilan (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, sahip, ${tur})
      SELECT ${r}.malzeme_id, y.k, y.p, y.s, y.q, COALESCE(${r}.uretim_emri_id, (SELECT uretim_emri_id FROM stok_parti WHERE id = ${r}.parti_id)), ${isaret} * y.m
        FROM (VALUES (${r}.kaynak_konum_id, ${r}.parti_id, ${r}.kaynak_statu_id, COALESCE(${r}.kaynak_kalite_durumu, 'serbest'), -${r}.miktar),
                     (${r}.hedef_konum_id, COALESCE(${r}.hedef_parti_id, ${r}.parti_id), ${r}.hedef_statu_id, COALESCE(${r}.hedef_kalite_durumu, 'serbest'), ${r}.miktar)) y(k, p, s, q, m) WHERE y.k IS NOT NULL;`;
  const tetik = async (tablo: string, govde: string): Promise<void> => {
    await sahip.sorgu(`CREATE FUNCTION test_elle_${tablo}() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$ BEGIN ${govde} RETURN NULL; END $$`);
    await sahip.sorgu(`CREATE TRIGGER test_elle AFTER INSERT OR UPDATE OR DELETE ON ${tablo} FOR EACH ROW WHEN (session_user = '${ben}') EXECUTE FUNCTION test_elle_${tablo}()`);
  };
  for (const [tablo, tur] of [['stok_bakiye', 'stok'], ['stok_pay', 'pay']] as const) {
    // Elle yazılan hareketin payını ürünün tetiği yazar; o yazma testin değildir.
    await tetik(tablo, `IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF; IF TG_OP <> 'INSERT' THEN ${yaz('OLD', '-', tur)} END IF; IF TG_OP <> 'DELETE' THEN ${yaz('NEW', '', tur)} END IF;`);
  }
  await tetik('stok_hareketi', `IF TG_OP = 'INSERT' THEN ${hareket('NEW', -1, 'stok')} ELSIF TG_OP = 'UPDATE' THEN ${hareket('OLD', -1, 'hareket')} ${hareket('NEW', 1, 'hareket')} END IF;`);
  await sahip.sorgu(`CREATE FUNCTION test_elle_acilis() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
    BEGIN IF pg_trigger_depth() = 1 THEN DELETE FROM test_elle_yazilan WHERE malzeme_id = NEW.malzeme_id; END IF; RETURN NULL; END $$`);
  await sahip.sorgu('CREATE TRIGGER test_elle AFTER INSERT ON stok_pay_acilis FOR EACH ROW EXECUTE FUNCTION test_elle_acilis()');
};

// Açılış tabloları beklemeden kilitler; o anda çalışan otomatik temizlik onu geri çevirir. Ürün gece yeniden dener, açılışı doğrudan çağıran test deneyemez.
export const payTemizliginiDurdur = async (sahip: Db): Promise<void> => {
  for (const t of ['stok_hareketi', 'stok_bakiye', 'stok_rezerve', 'stok_artan_devri', 'stok_pay_devri']) await sahip.sorgu(`ALTER TABLE ${t} SET (autovacuum_enabled = false)`);
};

const YER = (a: string): string => `${a}.malzeme_id, ${a}.konum_id, ${a}.parti_id, ${a}.statu_id, ${a}.kalite_durumu`;
const TOPLAM = `
  SELECT format('malzeme %s, konum %s, lot %s, hâl %s, %s: stok %s, payların toplamı %s', malzeme_id, konum_id, COALESCE(parti_id::text, '-'), statu_id, kalite_durumu, sum(b), sum(p)) AS fark
    FROM (SELECT ${YER('x')}, x.miktar AS b, 0::numeric AS p FROM stok_bakiye x WHERE x.statu_id IS NOT NULL
          UNION ALL SELECT ${YER('x')}, 0, x.miktar FROM stok_pay x
          UNION ALL SELECT ${YER('e')}, -e.stok, -e.pay FROM test_elle_yazilan e WHERE e.statu_id IS NOT NULL) t
   WHERE malzeme_id IN (SELECT a.malzeme_id FROM stok_pay_acilis a WHERE a.kapanis IS NULL)
   GROUP BY malzeme_id, konum_id, parti_id, statu_id, kalite_durumu HAVING sum(b) <> sum(p)`;
// Açılışta yazılan satırlar, ondan sonraki hareketler ve devirler toplanınca kaydın kendisi çıkar.
const OZET = `
  WITH a AS (SELECT * FROM stok_pay_acilis WHERE kapanis IS NULL AND malzeme_id IS NOT NULL),
  h AS (SELECT h.*, COALESCE(h.uretim_emri_id, p.uretim_emri_id) AS sahip FROM stok_hareketi h JOIN a ON a.malzeme_id = h.malzeme_id AND h.id > COALESCE(a.son_hareket_id, 0)
          LEFT JOIN stok_parti p ON p.id = h.parti_id)
  SELECT format('malzeme %s, konum %s, lot %s, hâl %s, %s, iş %s: hesaplanan %s, yazılı %s', malzeme_id, konum_id, COALESCE(parti_id::text, '-'), statu_id, kalite_durumu, COALESCE(sahip::text, '-'), sum(m), sum(y)) AS fark
    FROM (SELECT a.malzeme_id, s.konum_id, s.parti_id, s.statu_id, s.kalite_durumu, s.uretim_emri_id AS sahip, s.miktar AS m, 0::numeric AS y FROM stok_pay_acilis_satiri s JOIN a ON a.id = s.acilis_id
          UNION ALL SELECT malzeme_id, kaynak_konum_id, parti_id, kaynak_statu_id, COALESCE(kaynak_kalite_durumu, 'serbest'), sahip, -miktar, 0 FROM h WHERE kaynak_konum_id IS NOT NULL
          UNION ALL SELECT malzeme_id, hedef_konum_id, COALESCE(hedef_parti_id, parti_id), hedef_statu_id, COALESCE(hedef_kalite_durumu, 'serbest'), sahip, miktar, 0 FROM h WHERE hedef_konum_id IS NOT NULL
          UNION ALL SELECT ${YER('d')}, d.eski_emir_id, -d.miktar, 0 FROM stok_pay_devri d JOIN a ON a.id = d.acilis_id
          UNION ALL SELECT ${YER('d')}, d.yeni_emir_id, d.miktar, 0 FROM stok_pay_devri d JOIN a ON a.id = d.acilis_id
          UNION ALL SELECT ${YER('p')}, p.uretim_emri_id, 0, p.miktar FROM stok_pay p JOIN a ON a.malzeme_id = p.malzeme_id
          UNION ALL SELECT ${YER('e')}, e.sahip, -e.hareket, -e.pay FROM test_elle_yazilan e JOIN a ON a.malzeme_id = e.malzeme_id) t
   WHERE statu_id IS NOT NULL GROUP BY malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, sahip HAVING sum(m) <> sum(y)`;
// Bir işin parçası başka ailenin işine yalnız ayırma, artan verme ve lot bağlamayla ya da işi kapandıktan sonra geçer. Taşınan yabancı parça önce taşıyana
// yazılır, varınca aynı hareketle sahibine döner (alma, sonra tasima); o dönüş, toplamı alınanı aşmadıkça parça vermek değildir.
const BASKA_AILE = `
  WITH RECURSIVE ust(id, kok) AS (SELECT id, id FROM uretim_emri WHERE ust_emir_id IS NULL UNION ALL SELECT e.id, u.kok FROM uretim_emri e JOIN ust u ON u.id = e.ust_emir_id)
  SELECT format('malzeme %s: açık iş %s parçasını başka işe verdi (%s, neden %s, %s)', d.malzeme_id, d.eski_emir_id, d.yeni_emir_id, d.neden, d.miktar) AS fark
    FROM stok_pay_devri d JOIN ust a ON a.id = d.eski_emir_id JOIN ust b ON b.id = d.yeni_emir_id JOIN uretim_emri e ON e.id = d.eski_emir_id
   WHERE a.kok <> b.kok AND d.neden NOT IN ('ayir', 'artan', 'bagla', 'geri') AND e.durum IN ('planli', 'basladi')
     AND NOT (d.neden = 'tasima' AND d.miktar + (SELECT COALESCE(sum(t.miktar), 0) FROM stok_pay_devri t WHERE t.id <> d.id AND t.hareket_id = d.hareket_id AND t.neden = 'tasima' AND t.eski_emir_id = d.eski_emir_id AND t.yeni_emir_id = d.yeni_emir_id)
       <= (SELECT COALESCE(sum(g.miktar), 0) FROM stok_pay_devri g WHERE g.hareket_id = d.hareket_id AND g.neden = 'alma' AND g.eski_emir_id = d.yeni_emir_id AND g.yeni_emir_id = d.eski_emir_id))`;
const HATA = `SELECT format('malzeme %s: kayıt hatayla kapandı', malzeme_id) AS fark FROM stok_pay_acilis WHERE kapanis_nedeni = 'hata'`;

export async function payFarklari(db: Db): Promise<string[]> {
  // Bazı testler göç klasörünün bir bölümüyle kurulur.
  if ((await db.tek<{ var: boolean }>("SELECT to_regclass('stok_pay') IS NOT NULL AS var"))?.var !== true) return [];
  return [...await db.sorgu<{ fark: string }>(TOPLAM), ...await db.sorgu<{ fark: string }>(OZET), ...await db.sorgu<{ fark: string }>(BASKA_AILE), ...await db.sorgu<{ fark: string }>(HATA)].map((x) => x.fark);
}
export async function payKaydiniDenetle(db: Db): Promise<void> {
  const farklar = await payFarklari(db);
  if (farklar.length > 0) throw new Error(`Parça sahibi kaydı stoku tutmuyor:\n${farklar.slice(0, 10).join('\n')}`);
}
