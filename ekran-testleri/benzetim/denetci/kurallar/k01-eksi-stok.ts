import { ONAYLI_EKSI } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Satır satır bakılır (istasyon, lot, statü, kalite): malzeme toplamı sıfırken frezede bir lotta +10, ötekinde -10 kalabilir.
// Onaylı eksi kişinin emre bağlı olmayan çıkışı ile onayla yazdığı fazla fason gönderimidir (STK-5051a): fazlası başka işin parçasından
// alınmaz, gidiş azaltılana dek eksi durur; azaltılan kısım izinden düşer. Terminal sayımının kendiliğinden yazdığı eksi (emri dolu) iş durulunca
// kapanmış olmalıdır; onaylı sayılırsa 4748 ve 4756 hiç görünmez. Satırın eksisi, onaylanan toplamı aşamaz.
export default kural({
  no: 'K1', ad: 'Onaylı eksi dışında hiçbir istasyon, lot ve statü satırı eksi değil', an: 'durulunca', dayanak: '4748, 4756',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ yer: string; miktar: string; onayli: string }>(`
      SELECT concat_ws(', ', COALESCE(m.stok_kodu, m.no::text), k.kod, 'lot ' || p.lot_no, 'statü ' || b.statu_id, b.kalite_durumu) AS yer, b.miktar::text AS miktar,
        trim_scale(${ONAYLI_EKSI('b', 'b.kalite_durumu')})::text AS onayli
      FROM stok_bakiye b JOIN malzeme_katalog_karti m ON m.no = b.malzeme_id JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.miktar < 0 ORDER BY 1`);
    const [say] = await vt.sorgu<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye');
    const asan = satirlar.filter((s) => -Number(s.miktar) > Number(s.onayli));
    const izinli = satirlar.length - asan.length;
    return {
      denetlenen: say?.n ?? 0, birim: 'stok satırı',
      bulgular: asan.map((s) => ({ yer: s.yer, beklenen: s.onayli === '0' ? '0 ya da fazlası' : `en az -${s.onayli} (onaylı)`, gelen: s.miktar })),
      ...(izinli > 0 ? { notlar: [`${String(izinli)} satır onaylı eksi`] } : {}),
    };
  },
});
