/** Browser side of the upload route: POST multipart `file`, get `{ key }`. Null on any failure (the report still goes). */
export async function uploadReportFile(
  uploadUrl: string,
  blob: Blob,
  filename: string,
  doFetch: typeof fetch = fetch
): Promise<string | null> {
  try {
    const form = new FormData()
    form.set("file", blob, filename)
    const res = await doFetch(uploadUrl, { method: "POST", body: form })
    if (!res.ok) return null
    const data = (await res.json()) as { key?: unknown }
    return typeof data.key === "string" && data.key ? data.key : null
  } catch {
    return null
  }
}
