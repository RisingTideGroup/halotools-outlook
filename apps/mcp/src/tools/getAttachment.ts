import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getAttachmentContent, ATTACHMENT_FETCH_LIMIT_BYTES } from "@iusehalo/halo-api";

const inputSchema = {
  attachment_id: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      "Halo attachment id (from a ticket's attachments list, `GET /Attachment?ticket_id=…`, or an action's attachment ids).",
    ),
  url: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Alternative to attachment_id: an inline-image link exactly as it appears in a note's HTML, e.g. '/attachment/image?token=…' or the absolute form on the Halo host. Only the tenant host and Halo's CDN are fetched.",
    ),
  max_bytes: z
    .number()
    .int()
    .positive()
    .max(ATTACHMENT_FETCH_LIMIT_BYTES)
    .optional()
    .describe(`Byte cap for the download. Default and maximum ${ATTACHMENT_FETCH_LIMIT_BYTES} (5 MB).`),
};

export function registerGetAttachment(server: McpServer): void {
  server.registerTool(
    "getAttachment",
    {
      title: "Download a ticket attachment or inline image",
      description:
        "Fetch the bytes of a Halo attachment so you can look at it. Halo's JSON API never returns file contents — `GET /Attachment/{id}` answers a signed CDN link and inline screenshots in notes are `/attachment/image?token=…` links — so haloApiGet on those paths fails with a non-JSON error. Use this tool instead: pass the attachment id, or the image URL from a note's `note_html`. Images come back as viewable image content (plus a small JSON header with filename, content type and size); any other file type comes back as JSON {filename, contentType, size, base64}. Downloads are capped at 5 MB.",
      inputSchema,
    },
    async ({ attachment_id, url, max_bytes }) => {
      if ((attachment_id === undefined) === (url === undefined)) {
        return {
          isError: true,
          content: [{ type: "text", text: "Provide exactly one of attachment_id or url." }],
        };
      }
      const file = await getAttachmentContent(attachment_id ?? (url as string), {
        maxBytes: max_bytes,
      });
      const base64 = Buffer.from(file.bytes).toString("base64");
      const header = {
        id: file.id || undefined,
        filename: file.filename || undefined,
        contentType: file.contentType,
        size: file.size,
      };
      if (file.contentType.startsWith("image/")) {
        return {
          content: [
            { type: "text", text: JSON.stringify(header) },
            { type: "image", data: base64, mimeType: file.contentType },
          ],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ ...header, base64 }) }],
      };
    },
  );
}
