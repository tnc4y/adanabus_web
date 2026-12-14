# AdanaBus Web

Adana otobüslerini canlı takip eden, mobil ve masaüstü uyumlu web uygulaması. [AdanaBus Flutter uygulamasının](https://github.com/tnc4y/adanabus) aynı veri kaynaklarını kullanan, sıfırdan yazılmış web sürümü.

- **Arayüz:** React 19 + Tailwind CSS v4 + [Liquid Glass UI](https://liquidglass.onemorethink.dev) (WebGL2 cam bileşenler; tema geçişi `sweepPage` dalgasıyla)
- **Harita:** MapLibre GL + [OpenFreeMap](https://openfreemap.org) vektör karoları (ücretsiz, API anahtarı ve kullanım sınırı yok). Açık temada *Positron*, koyu temada *Dark* stili.
- **Motor:** `server/` altındaki kod iki yerde çalışabilir: bir Node sunucusunda (7/24 veri toplar) ya da sunucusuz yayında tarayıcının içinde (aşağıya bak).
- **Sunucu (isteğe bağlı):** Node proxy'si + veri toplayıcı (`server/`). Kimlik bilgileri yalnızca sunucuda durur; Adana API'si zaten yalnızca kendi sitesine CORS izni verdiği için tarayıcıdan doğrudan çağrılamaz. Sunucu çalıştığı sürece tüm hatların otobüslerini izler; durak arası süreleri, trafiği, seferleri ve molaları Node'un yerleşik SQLite'ına (`node:sqlite`, `.cache/adanabus.db`) kaydeder.

## Çalıştırma

```bash
cp .env.example .env   # isteğe bağlı: ADANA_EMAIL, ADANA_PASSWORD (hat listesini Adana API'sinden yenilemek için)
npm install
npm run dev            # http://localhost:5173 (API aynı sunucuda: /api/*)
```

Üretim:

```bash
npm run build
npm start              # dist/ + /api/* → http://localhost:8787 (PORT ile değişir)
```

Node 24+ gerekir (sunucu TypeScript dosyalarını doğrudan çalıştırır ve yerleşik `node:sqlite` modülünü kullanır).

### Ortam değişkenleri (`.env`)

| Değişken | Ne işe yarar |
| --- | --- |
| `ADANA_EMAIL`, `ADANA_PASSWORD` | Adana API'si (hat listesi). Yoksa `public/data/routes.json` kullanılır |
| `KENTKART_TOKEN` | *İsteğe bağlı.* Kentkart anahtarı; boşsa koddaki istemci anahtarı (`server/defaults.ts`) kullanılır |
| `PORT` | Üretim sunucusunun portu (varsayılan 8787) |
| `TOMTOM_KEY` | *İsteğe bağlı.* Verilirse haritaya TomTom trafik akış karoları eklenir (ücretsiz katmanda günde ~50.000 karo). Verilmezse yalnızca otobüslerden ölçülen trafik gösterilir. |
| `COLLECTOR=off` | Arka plan toplayıcıyı kapatır: yalnızca o an açık olan hatlar yoklanır (daha az istek, daha az öğrenme) |
| `COLLECT_INTERVAL` | Otobüsü olan hatların yoklama aralığı, saniye (varsayılan 30, en az 15) |
| `CORS_ORIGINS` | API'yi çağırabilecek başka siteler, virgülle (örn. `https://kullanici.github.io`). Arayüz ayrı yerde (GitHub Pages) yayınlanıyorsa gerekli |
| `VITE_API_BASE` | *Derleme sırasında.* Arayüzün kullanacağı API adresi; boşsa sayfayı sunan sunucu kullanılır |
| `VITE_ENGINE=browser` | *Derleme sırasında.* Sunucusuz derleme: motor tarayıcıda çalışır (GitHub Pages) |
| `VITE_KENTKART_TOKEN` | *Derleme sırasında, isteğe bağlı.* Tarayıcının Kentkart'a göndereceği başka bir anahtar |

## GitHub Pages'te yayınlama (sunucusuz)

Canlı site: **https://tnc4y.github.io/adanabus_web/**

Uygulama sunucu olmadan da çalışır. Statik derlemede (`VITE_ENGINE=browser`) sunucudaki motorun aynısı (`server/`: toplayıcı, araç durumları, varış tahmini, trafik, rota planlayıcı) ziyaretçinin tarayıcısında, bir **Web Worker** içinde çalışır (`src/engine/`):

- **Canlı otobüsler ve durak varışları** doğrudan Kentkart'tan gelir; Kentkart her siteye CORS izni veriyor. (Kentkart'ın Cloudflare koruması `http://localhost` kaynaklı istekleri 403 ile reddeder; bu yüzden statik derleme yerelde canlı veri göstermez, `github.io` üzerinde gösterir. Yerelde geliştirme için `npm run dev` kullan.)
- **Hat listesi, güzergâhlar, duraklar ve sefer saatleri** sitenin içindeki `public/data/` dosyalarından başlar (`npm run data` üretir). Adana API'si tarayıcıya izin vermediği için hat listesi böyle taşınır.
- **Öğrenilen veriler** (durak arası süreler, molalar, yol hızları) ziyaretçinin cihazında, IndexedDB'de tutulur; site o cihazda kullanıldıkça tahminler iyileşir. Sunuculu kurulumdaki gibi 7/24 ve herkes için ortak öğrenme yoktur.
- Motor yalnızca bakılan hatları (şehir haritası açıkken tüm hatları) yoklar; sekme arka plandayken durur.

Kurulum: depoda *Settings → Pages → Source* = **GitHub Actions**; başka bir şey gerekmez. `.github/workflows/pages.yml` her `main` gönderiminde ve her gece 03:30'da güzergâh/tarife verisini yenileyip siteyi yayınlar.

Kentkart istemci anahtarı (mobil uygulamanın kullandığının aynısı) `server/defaults.ts` içindedir; gizli değildir, çünkü siteyi açan her tarayıcı onu gönderir. İsteğe bağlı depo gizli değişkenleri: `KENTKART_TOKEN` (başka bir anahtar kullanmak için), `ADANA_EMAIL` / `ADANA_PASSWORD` (hat listesini her derlemede yenilemek için; yoksa `public/data/routes.json` kullanılır). Adana hesap bilgileri siteye hiçbir zaman girmez.

İstenirse arayüz yine bir sunucuya bağlanabilir: `VITE_API_BASE=https://sunucu-adresi` ile derle, sunucuda `CORS_ORIGINS` ayarla.

## Ekranlar

| Ekran | Ne gösterir |
| --- | --- |
| **Yakınımda** | Konuma (yoksa şehir merkezine) en yakın duraklar, yürüme mesafesi, ilk dört durağa gelen otobüsler ve dakikaları |
| **Hatlar** | 98 hat, şu an yolda olan araç sayısı, "Yolda olanlar" filtresi |
| **Rota** ("Nasıl giderim?") | Nereden/nereye (konum, adres araması, durak ya da haritadan nokta). Aktarmalı en fazla 3 otobüslük seçenekler, her biniş için **yetişme ihtimali**, kaçırılırsa sonraki otobüs, "en geç şu saatte çık" |
| **Favoriler** | Yıldızlanan duraklar (canlı varışlarıyla) ve hatlar — tarayıcıda saklanır |
| **Hat detayı** | Uyarılar (güzergâhtan ayrılan, trafikte takılan, yayından düşen otobüsler), yoldaki araç / trafik / sonraki kalkış özeti, **ilk duraktan kalkışlar** (durakta bekleyen ya da karşı yönü bitirip molaya girecek otobüsten), hat üzerindeki trafik çubuğu, durum rozetli araç kartları, durak zaman çizelgesi, öğrenilen istatistikler, sefer saatleri |
| **Yolculuk** ("Bu otobüsteyim") | Otobüsün içindeyken ineceğin durağı seç: geri sayım, olası varış aralığı, kalan durak/yol, aradaki durakların saatleri. Bir durak kala titreşim (ve izin verildiyse bildirim), isteğe bağlı ekranı açık tutma |
| **Durak detayı** | Kentkart'ın canlı varış tahmini (dakika + kaç durak önce) ve yanında aracın durumu ("güzergâhtan ayrıldı · gelmeyebilir", "trafikte bekliyor"), **henüz yola çıkmamış** otobüslerin tahmini varışları, duraktan geçen hatlar |

Üstteki arama (Liquid Glass `GlassSearch`) hatlarda ve 4.000+ durakta aynı anda arar. Telefonda içerik sürüklenebilir bir alt panelde, masaüstünde solda sabit panelde durur.

## Veri kaynakları

| Uç nokta | Kaynak | Kullanım |
| --- | --- | --- |
| `POST /api/token`, `POST /api/buses` | Adana Akıllı Kent API | Hat listesi (ad, yön, ilk/son durak). Not: `buses` canlı araç değil, **hat** listesi döndürür. |
| `POST /api/nearByStops` | Adana Akıllı Kent API | Durak kataloğu henüz oluşmadıysa yakın duraklar |
| `GET sep/pathInfo` | Kentkart | Güzergâh çizgisi, sıralı duraklar, **canlı araçlar** (`busList`: konum, plaka, `bearing`, son geçilen durak `stopId`), sefer saatleri (`scheduleList`) |
| `GET sep/nearest/bus` | Kentkart | Bir durağa gelen araçlar: **`timeDiff` (dakika)** ve **`stopDiff` (kaç durak kaldı)** — Kentkart'ın kendi resmî tahmini. Flutter uygulaması bunu kullanmıyordu. |

Adres araması [Photon](https://photon.komoot.io) (OpenStreetMap) ile yapılır; sorgular Adana sınırlarıyla kısıtlanır ve kullanıcının konumu gönderilmez. Haritadan seçilen noktanın adı en yakın duraktan yerelde üretilir.

Yerel API (`server/api.ts`): `/api/routes`, `/api/line?route&dir`, `/api/stop?id`, `/api/stops`, `/api/nearby?lat&lng`, `/api/vehicles`, `/api/traffic`, `/api/plan?from=lat,lng&to=lat,lng`, `/api/geocode?q`, `/api/status`, `/api/traffic-tile/{z}/{x}/{y}.png` (yalnızca `TOMTOM_KEY` varsa). Upstream istekleri birleştirilir ve kısa süre önbelleğe alınır; durak kataloğu tüm hatlar taranarak bir kez oluşturulur ve `.cache/stops.json`'a yazılır (24 saatte bir yenilenir).

## Hız, yön ve varış süresi nasıl hesaplanıyor?

Güncel takip sistemleri (Transit, Citymapper, Moovit, GTFS-Realtime tüketen uygulamalar, Optibus gibi operatör yazılımları) aynı temel adımları izler: ham GPS noktasını güzergâha eşle (*map matching*), ardışık konumlardan hız çıkar, gürültüyü filtrele, aracı harita üzerinde iki konum arasında yumuşak hareket ettir ve varışı resmî tahminle ya da kalan mesafe/hız modeliyle göster. Bu proje bunları şöyle uygular:

**1. Güzergâha eşleme** (`src/lib/geo.ts` → `project`). Her konum, güzergâh çizgisinin *segmentlerine* izdüşürülür (Flutter sürümü yalnızca en yakın köşe noktasını buluyordu). Sonuç: hattın başından itibaren kaç metre gidildiği (`along`) ve yoldan sapma (`offset`). Aynı caddeden iki kez geçen ring/gidiş-dönüş hatlarında aracın önceki konumu ipucu olarak kullanılır; böylece araç yanlış kola atlamaz.

**2. Hız** (`server/tracker.ts`). Kentkart hız göndermez; sunucu hesaplar:
- Yalnızca *değişen* konum yeni ölçümdür (upstream, GPS raporları arasında son konumu tekrar eder; Adana'da ~20 sn'de bir rapor geliyor).
- Anlık hız = iki ölçüm arasında **yol boyunca** gidilen mesafe ÷ geçen süre (kuş uçuşu değil; virajlar mesafeyi kısaltmaz).
- 90 km/sa üstünü ima eden sıçramalar ve büyük geri atlamalar (yeni sefer) hıza katılmaz.
- Sonuç zamana duyarlı üstel ortalamayla yumuşatılır (τ = 45 sn).
- Konum 50 sn'den uzun süre değişmezse hız sıfıra doğru söner → araç *Duruyor* ya da (bir durağa 35 m yakınsa) *Durakta*. 6 dk'dan eski konum *Sinyal eski*, güzergâhtan 120 m sapma *Güzergâh dışında* sayılır.
- İzlenen hatlar sunucuda 10 sn'de bir yoklanır; böylece tarayıcı açık olmasa da ölçümler kesintisiz birikir.

**3. Yön** — aracın kendi pusulası (`bearing`) varsa o; yoksa bulunduğu yol segmentinin yönü; o da yoksa son hareket yönü. Harita işaretçisindeki "burun" bu açıya döner ve en kısa yoldan döner (350° → 10° tersine dönmez).

**4. Varış süresi** (`server/eta.ts`)
- *Durak ekranı:* Kentkart'ın `timeDiff` tahmini (resmî).
- *Hat ve yolculuk ekranı:* durak durak toplanır. Her durak arası için üç kaynak harmanlanır: (1) son 25 dakikada bu hattın otobüslerinin **aynı aralıkta harcadığı süre**, (2) o aralığın gün tipi (hafta içi/cumartesi/pazar) ve saat için **öğrenilmiş** süresi (log-normal ortalama + sapma), (3) model: `uzunluk ÷ tipik hız + 15 sn durak`. Taze ölçüm yoksa trafik katsayısı uygulanır; ilk durağa yakın aralıklarda aracın kendi hızı da hesaba katılır. Her tahminle birlikte bir belirsizlik (σ) taşınır: yolculuk ekranındaki "büyük olasılıkla 23:28 – 23:31" aralığı buradan gelir.

**6. Araç durumu** (`server/fleet.ts`). Her otobüsün konum geçmişinden bir durum çıkarılır:

| Durum | Ne zaman |
| --- | --- |
| *İlk durakta* | İlk durağın 120 m yakınında, kalkış bekliyor (bekleme süresi gösterilir) |
| *Seferde* | Normal ilerliyor |
| *Yoğun trafik* | Son 2,5–7 dk'da ortalama 6 km/sa'ten yavaş ilerlemiş |
| *Takıldı* | Durak dışında 90 sn+ (ya da durakta 3 dk+) hiç kıpırdamamış; 10 dk+ ise "arıza, mola ya da sinyal sorunu olabilir" |
| *Güzergâh dışı* | Çizgiden 120 m+ uzakta (geçici sapma olabilir) |
| *Seferden ayrıldı* | Güzergâh dışında ve çizgiden **uzaklaşıyor**; öğrenilmiş bir garaja yöneliyorsa "garaja doğru gidiyor". Durak ekranında bu otobüsün dakikası üstü çizili ve "gelmeyebilir" yazar |
| *Son durakta* | Son durağa varmış |
| *Yayından düştü* | Liste'den kaybolmuş; son konumu 15 dk boyunca soluk gösterilir |

Garajlar elle girilmez: güzergâh dışında 10 dk+ duran otobüslerin konumları kümelenir; en az 3 farklı otobüsün park ettiği yer garaj sayılır.

**7. İlk duraktan kalkış ve mola.** Otobüs ilk duraktan çıktığında sefer başlar ve tarife saatiyle eşleştirilir (−6/+30 dk); fark **kalkış gecikmesi** olarak kaydedilir. Bir otobüs son durağa varıp karşı yönün ilk durağından kalktığında arada geçen süre **mola** olarak kaydedilir. Sonraki kalkış tahmini: önce ilk durakta bekleyen otobüsler, sonra karşı yönü bitirmekte olan otobüsler (son durağa varış ETA'sı + o hattın tipik molası), sırayla tarife saatlerine eşleştirilir; araç bulunamayan saatler "tarifeye göre, araç görünmüyor" diye gösterilir. Günün son seferinden sonra dönen otobüs kalkış sayılmaz (garaja gidiyordur).

**8. Trafik** (`server/traffic.ts`). Adana için ücretsiz ve açık bir trafik API'si yok; bu yüzden **otobüsler ölçüm aracı** olarak kullanılır (*probe vehicle* yöntemi):
- Şehir ~180 m'lik hücrelere ve 8 yöne bölünür (aynı yolun iki şeridi ayrı ölçülür).
- İki GPS konumu arasındaki yol boyu hız, geçilen her durak için 14 sn düşülerek ilgili hücrelere yazılır; trafikte duran otobüs de "yavaş ölçüm" verir. Son durakların 250 m'si (manevra) sayılmaz.
- *Şu anki hız:* son 15 dk'nın ağırlıklı ortalaması (yarı ömür 6 dk). *Alışılmış hız:* o hücrede ölçülmüş hızların 85. yüzdeliği (kalıcı histogram).
- Oran ≥ 0,6 akıcı, ≥ 0,4 orta, ≥ 0,22 yoğun, altı çok yoğun. Tek bir yavaş ölçüm "orta"dan kötü gösterilmez.
- Bir yoldan geçen **bütün hatların** otobüsleri aynı hücreyi besler; yani 140'ın güzergâhındaki trafik, aynı caddeden geçen 158'in ölçümleriyle de bilinir.

**9. Rota planlayıcı** (`server/planner.ts`). RAPTOR algoritması, tarife yerine **tahmin edilen seferler** üzerinde çalışır: yoldaki her otobüsün her durağa tahmini saati + henüz kalkmamış seferlerin (kalkış + öğrenilen yol süresi) saatleri. Yürüme 4,3 km/sa, kuş uçuşunun 1,3 katı; başlangıç/bitişe en fazla 900 m, aktarmada en fazla 350 m yürünür. **Yetişme ihtimali** = `Φ(pay ÷ √(σ₁² + σ₂² + …))`: pay, otobüsten önce durakta olacağın süre; σ'lar gelinen otobüsün varış ve binilecek otobüsün geliş belirsizliği. ≥ %85 rahat, ≥ %60 büyük ihtimalle, ≥ %35 riskli, altı zor. Kaçırılırsa aynı hattın sonraki otobüsü de gösterilir.

### Toplanan veri

| Tablo | İçerik | Ne için |
| --- | --- | --- |
| `segment_stats` | Hat/yön/durak arası/gün tipi/saat başına süre istatistiği (son ~60 ölçüm ağırlığında) | Varış tahmini |
| `segment_obs` | Ham durak arası ölçümleri | İleride analiz |
| `trips` | Her tam sefer: plaka, kalkış, varış, tarife saati, gecikme | Uçtan uca süre, gecikme |
| `layovers` | Son durakta mola süreleri | Sonraki kalkış tahmini |
| `parks` | Güzergâh dışında uzun duruşlar | Garajları öğrenme |
| `cell_base` | Trafik hücrelerinin hız histogramı | "Alışılmış hız" |

Ham veriler 60 gün tutulur. Toplayıcı yükü sınırlı tutar: izlenen (ekranda açık) hatlar 10 sn'de, otobüsü olan hatlar 30 sn'de, seferi yaklaşan/karşı yönü çalışan hatlar 60 sn'de, diğerleri 5 dk'da bir ve en fazla 4 istek aynı anda yoklanır; hafif uç nokta (`resultType=010000`, ~0,6 KB) kullanılır. Upstream'e yük bindirmek istemiyorsan `COLLECTOR=off`.

**5. Harita işaretçileri** (`src/map/transitMap.ts`). Her otobüs hat renginde bir disk (5 haneli hatlarda hap), üzerinde hat numarası ve yönünü gösteren bir burun. Yeni konum geldiğinde işaretçi 1,6 sn'de **güzergâh boyunca** kayar (köşe kesmez). Duraklar güzergâh renginde halka; seçili araçta geçilen duraklar soluklaşır, aracın önündeki yol koyu renkle vurgulanır. Genel durak kataloğu yalnızca sokak ölçeğinde (zoom ≥ 14,6) çizilir.

## Mobil uygulama (Flutter)

`mobile/` klasöründe iPhone ve Android için Flutter uygulaması var. Her telefonda iOS görünümündedir; web ile aynı Liquid Glass panelleri, renkleri ve açık/koyu temayı kullanır. Harita yine ücretsiz OpenFreeMap'tir (MapLibre).

**Motor tek:** uygulama, web sitesinin motorunu (`server/` + `src/engine/core.ts`) görünmeyen bir WebView'de çalıştırır. Varış tahmini, araç durumları, trafik ve öğrenilen süreler iki yerde ayrı ayrı yazılmaz; motorda yapılan bir düzeltme web'e de mobile de gelir.

- `npm run engine` motoru tek dosya olarak `mobile/assets/engine/engine.js`'e derler (`src/engine/embed.ts`). Motor kodu değişince bunu çalıştırıp uygulamayı yeniden derle.
- WebView'in adresi yayındaki sitedir; hat/durak verisi oradan gelir (her gece yenilenir). Kentkart da bu `https` kaynağını kabul eder.
- Uygulamanın kendi kodu `mobile/lib/` altındadır: `engine/` (WebView köprüsü), `map/` (harita ve sahne), `screens/` (Yakınımda, Hatlar, Favoriler, hat, durak), `widgets/glass.dart` (cam paneller).

```bash
cd mobile && flutter run
```

iOS 16 ve üstü gerekir. Henüz yok: rota planlayıcı, "Bu otobüsteyim" yolculuk modu, şehir haritası ve bildirimler (bildirimler ikinci aşamada Firebase ile gelecek).

## Proje yapısı

```
server/            Node proxy: upstream istemcileri, araç takipçisi, /api/* uç noktaları, üretim sunucusu
src/lib/           Paylaşılan tipler, geometri, ETA modeli, biçimlendirme, tema, yönlendirme, favoriler
src/map/           MapLibre haritası: katmanlar ve hareketli otobüs işaretçileri
src/app/           Uygulama bağlamı, harita bileşeni, mobil alt panel
src/views/         Ekranlar (Yakınımda, Hatlar, Rota, Favoriler, Hat, Durak, Yolculuk)
server/fleet.ts    Araç durumları, seferler, molalar, garajlar, kalkış tahmini
server/traffic.ts  Otobüslerden trafik ölçümü
server/eta.ts      Öğrenilen durak arası süreler ve varış tahmini
server/planner.ts  Aktarmalı rota planlayıcı (RAPTOR)
server/collector.ts  Arka plan yoklayıcı
server/store.ts    Öğrenilen veriler (arka uç: server/sqlite.ts ya da tarayıcıda bellek + IndexedDB)
server/platform.ts Motorun çalıştığı yere bağlı kısımlar (Node: server/node.ts, tarayıcı: src/engine/worker.ts)
server/routes.ts   /api/* yanıtları (HTTP'den bağımsız); server/api.ts bunu HTTP'ye sarar
src/engine/        Sunucusuz motor: core.ts; web'de Web Worker (worker.ts), mobilde WebView (embed.ts)
mobile/            Flutter uygulaması (iPhone ve Android)
scripts/build-data.ts  public/data/ (hat listesi, ağ, duraklar) üretir: npm run data
src/components/liquid-glass/   Liquid Glass UI (shadcn ile kuruldu, dosyalar değiştirilmeden)
```

## Bilinen sınırlar

- ETA'lar tahmindir; trafik ve operasyonel değişiklikler fark yaratır. Öğrenilmiş süreler sunucu çalıştıkça iyileşir: ilk günlerde tahminler çoğunlukla modelden gelir.
- Trafik yalnızca otobüslerin geçtiği yollarda ve son 15 dk'da otobüs geçtiyse bilinir; gece kapsama düşüktür.
- Kentkart canlı listesinde sefer numarası yok (`tripId` hep "0-1"); sefer–tarife eşleşmesi kalkış saatinden çıkarılır.
- Rota planlayıcı yürüme yolunu sokak ağı üzerinden değil, kuş uçuşu × 1,3 olarak hesaplar.
- Bir aracın hızı, sunucu o aracı en az iki farklı konumda gördükten sonra çıkar (ilk ~20–40 sn boş görünebilir).
- Şehir genelindeki araç görünümü tüm hatları tek tek taradığı için ~45 sn'de bir yenilenir; seçili hat 10 sn'de bir yenilenir.
