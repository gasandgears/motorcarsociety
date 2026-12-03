const entities: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => entities[char]);

export function formatRegistryShareEmail({ title, note, link }: { title: string; note: string; link: string }) {
  if (!/^https:\/\/www\.collectorlegacy\.com\/car-share\/[A-Za-z0-9_-]{43}$/.test(link)) {
    throw new Error("Invalid Collector Legacy share link.");
  }
  const car = escapeHtml(title);
  const href = escapeHtml(link);
  const message = note ? `<p><strong>A note from the sender:</strong><br>${escapeHtml(note).replace(/\r\n?|\n/g, "<br>")}</p>` : "";
  const guidance = "This private link opens only this car. You can confirm your interest on that page or choose Not interested to close your link.";
  return {
    text: `The Motorcar Society thought you might like to see this ${title}.\n\n${note ? `A note from the sender:\n${note}\n\n` : ""}Interested in this car? Open your private link:\n${link}\n\n${guidance}\n\nMotorcar Society Private Registry`,
    html: `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#191919;line-height:1.6;">
      <p>The Motorcar Society thought you might like to see this ${car}.</p>
      ${message}
      <p><a href="${href}" style="display:inline-block;padding:12px 20px;background:#981b27;color:#fff;text-decoration:none;font-weight:bold;border-radius:6px;">Interested in this car</a></p>
      <p style="overflow-wrap:anywhere;">If the button doesn’t open, copy this address: <a href="${href}">${href}</a></p>
      <p>${guidance}</p><p>Motorcar Society Private Registry</p>
    </body></html>`,
  };
}
