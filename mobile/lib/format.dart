// Text helpers, the same wording as the web site (src/lib/format.ts).

String _trLower(String s) => s.replaceAll('I', 'ı').replaceAll('İ', 'i').toLowerCase();
String _trUpper(String s) => s.replaceAll('i', 'İ').replaceAll('ı', 'I').toUpperCase();

final _letters = RegExp(r'[^A-Za-zÇĞİÖŞÜçğıöşü]');
final _wordStart = RegExp(r'(^|[\s\-(/.])(\p{L})', unicode: true);

/// Title-cases an upper-case Turkish stop name: "BALCALI PERON" → "Balcalı Peron".
String prettyName(String name) {
  if (name.isEmpty) return name;
  final letters = name.replaceAll(_letters, '');
  if (letters.isNotEmpty && letters != _trUpper(letters)) return name;
  return _trLower(name).replaceAllMapped(_wordStart, (m) => '${m[1]}${_trUpper(m[2]!)}');
}

String _decimal(double v) => v.toStringAsFixed(1).replaceAll('.', ',').replaceAll(RegExp(r',0$'), '');

String formatDistance(num m) => m < 1000 ? '${(m / 10).round() * 10} m' : '${_decimal(m / 1000)} km';

/// Walking minutes at a relaxed 80 m/min.
int walkMinutes(num m) => ((m * 1.25) / 80).round().clamp(1, 1 << 30);

String formatMinutes(int? min) {
  if (min == null) return '—';
  if (min <= 0) return 'Geliyor';
  if (min < 60) return '$min dk';
  return '${min ~/ 60} sa ${min % 60} dk';
}

String formatEta(num? seconds) {
  if (seconds == null) return '—';
  if (seconds < 45) return 'Geliyor';
  return formatMinutes((seconds / 60).round());
}

String formatSpeed(num? kmh) => kmh == null ? '— km/sa' : '${kmh.round()} km/sa';

String ago(int ms, [int? now]) {
  final s = (((now ?? DateTime.now().millisecondsSinceEpoch) - ms) / 1000).round().clamp(0, 1 << 30);
  if (s < 5) return 'şimdi';
  if (s < 60) return '$s sn önce';
  final m = (s / 60).round();
  if (m < 60) return '$m dk önce';
  return '${(m / 60).round()} sa önce';
}

String clock(int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  return '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}

int minutesUntil(int ms) => ((ms - DateTime.now().millisecondsSinceEpoch) / 60000).round().clamp(0, 1 << 30);

String compass(num deg) {
  const names = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
  return names[((((deg % 360) + 360) % 360) / 45).round() % 8];
}

const phaseLabel = {
  'service': 'Seferde',
  'terminal': 'İlk durakta bekliyor',
  'arrived': 'Son durağa vardı',
  'jam': 'Yoğun trafikte',
  'stuck': 'Duruyor',
  'offRoute': 'Güzergâh dışında',
  'leaving': 'Seferden ayrıldı',
  'lost': 'Sinyal yok',
};

const phaseShort = {
  'service': 'Seferde',
  'terminal': 'Kalkış bekliyor',
  'arrived': 'Vardı',
  'jam': 'Trafikte',
  'stuck': 'Takıldı',
  'offRoute': 'Güzergâh dışı',
  'leaving': 'Ayrıldı',
  'lost': 'Sinyal yok',
};

const stateLabel = {
  'moving': 'Hareket halinde',
  'slow': 'Yavaş ilerliyor',
  'stopped': 'Duruyor',
  'atStop': 'Durakta',
  'stale': 'Sinyal eski',
  'offRoute': 'Güzergâh dışında',
};

/// Today's departures from a line's timetable ("weekday", "saturday", "sunday").
List<String> todaySchedule(Map<String, List<String>> schedule, [DateTime? now]) {
  final d = (now ?? DateTime.now()).weekday;
  return schedule[d == DateTime.sunday ? 'sunday' : d == DateTime.saturday ? 'saturday' : 'weekday'] ?? const [];
}
