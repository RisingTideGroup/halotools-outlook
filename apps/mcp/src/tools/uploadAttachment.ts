import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { uploadAttachment } from "@iusehalo/halo-api";

const inputSchema = {
  ticket_id: z.number().int().positive().describe("Ticket to attach the file to."),
  filename: z
    .string()
    .min(1)
    .describe("Filename including extension, e.g. 'screenshot.png' or 'export.csv'."),
  data_base64: z
    .string()
    .min(1)
    .describe(
      "File contents as base64. A bare base64 string is fine; a data URI ('data:image/png;base64,…') is accepted too.",
    ),
  content_type: z
    .string()
    .optional()
    .describe("MIME type, e.g. 'image/png'. Defaults to application/octet-stream when omitted on a bare base64 payload."),
};

export function registerUploadAttachment(server: McpServer): void {
  server.registerTool(
    "uploadAttachment",
    {
      title: "Attach a file to a HaloPSA ticket",
      description:
        "Store a file (screenshot, log, export) on a ticket as a proper Halo attachment via POST /Attachment. Halo silently discards a bare base64 payload on that endpoint and only stores a data URI — this tool normalises the payload so the upload actually lands, and returns the stored record (id, filename, size). Use it instead of haloApiRaw for attachments. To reference the image inside a note afterwards, pass the returned id to getAttachment or link it from the ticket's attachments list.",
      inputSchema,
    },
    async ({ ticket_id, filename, data_base64, content_type }) => {
      const stored = await uploadAttachment({
        ticket_id,
        filename,
        data_base64,
        contenttype: content_type,
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                id: stored.id,
                ticket_id: stored.ticket_id,
                filename: stored.desc || stored.filename,
                content_type: stored.content_type,
                filesize: stored.filesize,
                isimage: stored.isimage,
                _warning: stored._warning,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );
}
