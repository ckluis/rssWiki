export function timeAgo(ms: number): string {
  let mins = Math.max(1, Math.round((Date.now() - ms) / 60000))
  if (mins < 60) return `${mins}m ago`
  let hours = Math.round(mins / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}
