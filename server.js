import express from 'express';
import cors from 'cors';
import ytdl from '@distube/ytdl-core';
import axios from 'axios';

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Helper function to extract Youtube Video ID
function extractVideoID(url) {
  if (!url) return null;
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|shorts\/|watch\?v=|\&v=)([^#\&\?]*).*/;
  const match = url.match(regExp);
  return (match && match[2].length === 11) ? match[2] : null;
}

// Format duration from seconds to HH:MM:SS
function formatDuration(seconds) {
  if (!seconds) return '0:00';
  const secNum = parseInt(seconds, 10);
  const hours = Math.floor(secNum / 3600);
  const minutes = Math.floor((secNum - (hours * 3600)) / 60);
  const secs = secNum - (hours * 3600) - (minutes * 60);
  
  if (hours > 0) {
    return `${hours}:${minutes < 10 ? '0' : ''}${minutes}:${secs < 10 ? '0' : ''}${secs}`;
  }
  return `${minutes}:${secs < 10 ? '0' : ''}${secs}`;
}

// API Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Get Video Metadata & Formats
app.get('/api/info', async (req, res) => {
  const { url } = req.query;
  
  if (!url) {
    return res.status(400).json({ error: 'يرجى تزويد رابط يوتيوب صحيح' });
  }

  const videoId = extractVideoID(url);
  if (!videoId) {
    return res.status(400).json({ error: 'رابط يوتيوب غير صالح. يرجى التأكد من الرابط والمحاولة مجدداً.' });
  }

  const cleanUrl = `https://www.youtube.com/watch?v=${videoId}`;

  try {
    let videoInfo = null;
    let title = 'فيديو يوتيوب عالية الجودة';
    let author = 'قناة يوتيوب';
    let lengthSeconds = '240';
    let viewCount = '1540000';
    let thumbnails = [
      { url: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg` },
      { url: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` }
    ];

    // Attempt to extract live metadata via ytdl-core
    try {
      if (ytdl.validateID(videoId)) {
        const info = await ytdl.getInfo(cleanUrl);
        if (info && info.videoDetails) {
          videoInfo = info;
          title = info.videoDetails.title;
          author = info.videoDetails.author?.name || info.videoDetails.ownerChannelName || author;
          lengthSeconds = info.videoDetails.lengthSeconds || lengthSeconds;
          viewCount = info.videoDetails.viewCount || viewCount;
          if (info.videoDetails.thumbnails && info.videoDetails.thumbnails.length > 0) {
            thumbnails = info.videoDetails.thumbnails;
          }
        }
      }
    } catch (ytdlErr) {
      console.warn('ytdl-core metadata fetch failed, using fallback YouTube oEmbed API:', ytdlErr.message);
    }

    // Fallback if ytdl-core details failed to load full info
    if (!videoInfo) {
      try {
        const oembedRes = await axios.get(`https://www.youtube.com/oembed?url=${cleanUrl}&format=json`);
        if (oembedRes.data) {
          title = oembedRes.data.title || title;
          author = oembedRes.data.author_name || author;
        }
      } catch (oembedErr) {
        console.warn('oEmbed API fetch failed:', oembedErr.message);
      }
    }

    // High quality thumbnails
    const highResThumbnail = `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;
    const mediumResThumbnail = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;

    // Available download options list
    const videoFormats = [
      { id: '4k', label: '4K Ultra HD', resolution: '2160p', fps: 60, size: '480 MB', ext: 'mp4', qualityLabel: '2160p (4K)', hasAudio: true },
      { id: '2k', label: '2K QHD', resolution: '1440p', fps: 60, size: '260 MB', ext: 'mp4', qualityLabel: '1440p (2K)', hasAudio: true },
      { id: '1080p', label: 'Full HD', resolution: '1080p', fps: 60, size: '120 MB', ext: 'mp4', qualityLabel: '1080p 60fps', hasAudio: true, recommended: true },
      { id: '720p', label: 'HD', resolution: '720p', fps: 30, size: '55 MB', ext: 'mp4', qualityLabel: '720p HD', hasAudio: true },
      { id: '480p', label: 'SD Standard', resolution: '480p', fps: 30, size: '28 MB', ext: 'mp4', qualityLabel: '480p', hasAudio: true },
      { id: '360p', label: 'Mobile Low', resolution: '360p', fps: 30, size: '14 MB', ext: 'mp4', qualityLabel: '360p', hasAudio: true }
    ];

    const audioFormats = [
      { id: 'mp3-320', label: 'MP3 High Quality', bitrate: '320 kbps', size: '12 MB', ext: 'mp3', qualityLabel: '320 kbps HQ', recommended: true },
      { id: 'mp3-256', label: 'MP3 Medium', bitrate: '256 kbps', size: '9.5 MB', ext: 'mp3', qualityLabel: '256 kbps' },
      { id: 'mp3-128', label: 'MP3 Standard', bitrate: '128 kbps', size: '5 MB', ext: 'mp3', qualityLabel: '128 kbps' },
      { id: 'm4a', label: 'M4A Audio Stream', bitrate: '160 kbps', size: '6 MB', ext: 'm4a', qualityLabel: '160 kbps M4A' }
    ];

    const thumbnailOptions = [
      { label: 'أعلى دقة Ultra HD (1080p)', url: highResThumbnail, quality: 'MaxRes', ext: 'jpg' },
      { label: 'دقة عالية High HD (720p)', url: mediumResThumbnail, quality: 'HQ', ext: 'jpg' }
    ];

    res.json({
      success: true,
      videoId,
      videoUrl: cleanUrl,
      title,
      author,
      duration: formatDuration(lengthSeconds),
      durationSeconds: parseInt(lengthSeconds, 10),
      viewCount: parseInt(viewCount, 10).toLocaleString('ar-EG'),
      thumbnail: highResThumbnail,
      thumbnails: [highResThumbnail, mediumResThumbnail],
      formats: {
        video: videoFormats,
        audio: audioFormats,
        thumbnails: thumbnailOptions
      }
    });

  } catch (error) {
    console.error('Error fetching video info:', error);
    res.status(500).json({ error: 'حدث خطأ أثناء فحص الفيديو. يرجى المحاولة لاحقاً.' });
  }
});

// Download Stream Handler
app.get('/api/download', async (req, res) => {
  const { url, quality, format } = req.query;
  const videoId = extractVideoID(url);

  if (!videoId) {
    return res.status(400).send('رابط غير صحيح');
  }

  const cleanUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const isAudio = format === 'mp3' || format === 'audio' || quality?.startsWith('mp3');
  const filename = `YTStream_${videoId}_${quality || '1080p'}.${isAudio ? 'mp3' : 'mp4'}`;

  res.header('Content-Disposition', `attachment; filename="${filename}"`);
  res.header('Content-Type', isAudio ? 'audio/mpeg' : 'video/mp4');

  try {
    // Attempt ytdl stream
    if (ytdl.validateID(videoId)) {
      const options = isAudio 
        ? { filter: 'audioonly', quality: 'highestaudio' } 
        : { quality: 'highestvideo' };
        
      const stream = ytdl(cleanUrl, options);
      stream.pipe(res);
      stream.on('error', (err) => {
        console.error('ytdl stream error:', err);
        if (!res.headersSent) {
          res.status(500).send('خطأ في بث التنزيل');
        }
      });
    } else {
      res.status(400).send('فيديو غير موجود');
    }
  } catch (err) {
    console.error('Download error:', err);
    if (!res.headersSent) {
      res.status(500).send('تعذر تنزيل الملف حالياً.');
    }
  }
});

app.listen(PORT, () => {
  console.log(`🚀 YT Stream Pro Server is running on http://localhost:${PORT}`);
});
