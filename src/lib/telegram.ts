import { getSettings } from './db';

export async function sendTelegramMessage(token: string, chatId: string | number, text: string): Promise<boolean> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      }),
    });
    const data = await res.json();
    return data.ok;
  } catch (err) {
    console.error('Error sending Telegram message:', err);
    return false;
  }
}

export async function getTelegramFileBuffer(token: string, fileId: string): Promise<{ buffer: Buffer; mimeType: string; fileName: string } | null> {
  try {
    // 1. Get file path from Telegram
    const fileRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${fileId}`);
    const fileData = await fileRes.json();
    if (!fileData.ok || !fileData.result?.file_path) {
      console.error('Telegram getFile failed:', fileData);
      return null;
    }

    const filePath = fileData.result.file_path;
    const downloadUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;

    // 2. Download the binary
    const downloadRes = await fetch(downloadUrl);
    if (!downloadRes.ok) {
      console.error('Telegram file download failed:', downloadRes.statusText);
      return null;
    }

    const arrayBuffer = await downloadRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Determine mime type and fileName
    const fileName = filePath.split('/').pop() || 'ticket_telegram.jpg';
    let mimeType = 'image/jpeg';
    if (fileName.toLowerCase().endsWith('.png')) mimeType = 'image/png';
    else if (fileName.toLowerCase().endsWith('.pdf')) mimeType = 'application/pdf';
    else if (fileName.toLowerCase().endsWith('.webp')) mimeType = 'image/webp';

    return { buffer, mimeType, fileName };
  } catch (err) {
    console.error('Error downloading Telegram file:', err);
    return null;
  }
}

export async function setTelegramWebhook(token: string, webhookUrl: string): Promise<{ ok: boolean; description?: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: webhookUrl }),
    });
    return await res.json();
  } catch (err: any) {
    return { ok: false, description: err.message };
  }
}

export async function getTelegramWebhookInfo(token: string): Promise<any> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`);
    return await res.json();
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}
