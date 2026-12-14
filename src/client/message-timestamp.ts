export function localValue(day: number, time: string) {
  const date = new Date(day);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${time}`;
}
export function timestampMillis(value: string) {
  const date = new Date(value);
  // Local Date parsing can silently advance a nonexistent wall time during a DST gap.
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value) ||
    !Number.isFinite(+date) ||
    +date < 0 ||
    localValue(+date, date.toTimeString().slice(0, 5)) !== value.slice(0, 16)
  )
    return undefined;
  return +date;
}
