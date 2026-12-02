const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

export const formatTime = (date: Date | string | number) => time.format(new Date(date));

/** "lundi 1 décembre" */
export const formatDay = (date: Date | string | number) => day.format(new Date(date));

/** "lun. 1 déc." */
export const formatShortDay = (date: Date | string | number) => shortDay.format(new Date(date));

/** "20:00 – 23:00" */
export const formatRange = (start: Date | string, end: Date | string) => `${formatTime(start)} – ${formatTime(end)}`;

/** "à l'instant", "il y a 5 min", "il y a 2 h", or the time. */
export function formatAgo(date: Date | string | number, now = Date.now()): string {
  const minutes = Math.round((now - new Date(date).getTime()) / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 24 * 60) return `il y a ${Math.floor(minutes / 60)} h`;
  return formatShortDay(date);
}

/** The écoute's number, as the website shows it. */
export const ecouteTitle = (id: number) => `Écoute n°${id}`;

export const sameDay = (a: Date | number, b: Date | number) => new Date(a).toDateString() === new Date(b).toDateString();

/** "Marie Dupont" → "MD", for a participant's circle. */
export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';

/** "4:05", "1:02:07": how long a call has lasted. */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** "45 min", "3 h 05": a length of time in words, for history and statistics. */
export function formatSpan(seconds: number): string {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}
