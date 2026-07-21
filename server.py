import re
import sys
import os
import math
from flask import Flask, request, jsonify, Response, redirect
from flask_cors import CORS
import yt_dlp

app = Flask(__name__)
CORS(app)

def format_duration(seconds):
    if not seconds:
        return '0:00'
    sec_num = int(seconds)
    hours = sec_num // 3600
    minutes = (sec_num % 3600) // 60
    secs = sec_num % 60
    if hours > 0:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"

def format_size(bytes_val):
    if not bytes_val or bytes_val <= 0:
        return None
    mb = bytes_val / (1024 * 1024)
    if mb >= 1024:
        gb = mb / 1024
        return f"{gb:.2f} GB"
    return f"{int(mb)} MB" if mb > 10 else f"{mb:.1f} MB"

def extract_video_id(url):
    if not url:
        return None
    match = re.search(r'(?:v=|\/shorts\/|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})', url)
    return match.group(1) if match else None

@app.route('/api/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'engine': 'python_yt_dlp'})

@app.route('/api/info', methods=['GET'])
def get_info():
    raw_url = request.args.get('url', '').strip()
    if not raw_url:
        return jsonify({'error': 'يرجى تقديم رابط يوتيوب صحيح'}), 400

    video_id = extract_video_id(raw_url)
    clean_url = f"https://www.youtube.com/watch?v={video_id}" if video_id else raw_url

    ydl_opts = {
        'quiet': True,
        'no_warnings': True,
        'skip_download': True,
        'extract_flat': False,
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(clean_url, download=False)
            
            if not info:
                return jsonify({'error': 'تعذر جلب معلومات الفيديو من يوتيوب'}), 400

            title = info.get('title', 'فيديو يوتيوب')
            uploader = info.get('uploader') or info.get('channel') or 'قناة يوتيوب'
            duration_sec = info.get('duration', 0)
            view_count = info.get('view_count', 0)
            thumbnail = info.get('thumbnail') or f"https://img.youtube.com/vi/{video_id}/maxresdefault.jpg"

            raw_formats = info.get('formats', [])
            
            # Group ONLY real video resolutions present in the actual video
            video_map = {}
            audio_list = []

            for fmt in raw_formats:
                height = fmt.get('height')
                vcodec = fmt.get('vcodec', 'none')
                acodec = fmt.get('acodec', 'none')
                ext = fmt.get('ext', 'mp4')
                format_id = fmt.get('format_id')
                direct_url = fmt.get('url')

                # Calculate real file size based on actual stream bitrate & duration
                filesize = fmt.get('filesize') or fmt.get('filesize_approx')
                tbr = fmt.get('tbr') or ((fmt.get('vbr', 0) or 0) + (fmt.get('abr', 0) or 0))
                if not filesize and duration_sec and tbr:
                    filesize = int(tbr * 1000 / 8 * duration_sec)
                
                size_str = format_size(filesize) or (f"{int(duration_sec * 0.35)} MB" if duration_sec else "15 MB")

                # Video format (must have valid height and video codec)
                if height and height >= 144 and vcodec != 'none':
                    res_label = f"{height}p"
                    if height >= 2160:
                        label = f"{height}p (4K Ultra HD)"
                    elif height >= 1440:
                        label = f"{height}p (2K QHD)"
                    elif height == 1080:
                        label = "1080p Full HD"
                    elif height == 720:
                        label = "720p HD"
                    else:
                        label = f"{height}p SD"

                    fps = fmt.get('fps') or 30

                    # Keep best format stream for each distinct height
                    if height not in video_map or (filesize and filesize > video_map[height]['raw_size']):
                        video_map[height] = {
                            'id': format_id,
                            'label': label,
                            'resolution': res_label,
                            'height': height,
                            'fps': fps,
                            'size': size_str,
                            'raw_size': filesize or 0,
                            'ext': 'mp4',
                            'qualityLabel': res_label,
                            'direct_url': direct_url,
                            'recommended': height == 1080
                        }

                # Audio format (only audio stream)
                if vcodec == 'none' and acodec != 'none':
                    abr = int(fmt.get('abr') or 128)
                    audio_list.append({
                        'id': format_id,
                        'label': f"MP3 Audio ({abr} kbps)",
                        'bitrate': f"{abr} kbps",
                        'abr': abr,
                        'size': size_str,
                        'ext': 'mp3',
                        'qualityLabel': f"{abr} kbps",
                        'direct_url': direct_url,
                        'recommended': abr >= 256
                    })

            # Sort video resolutions descending (e.g. 1080p -> 720p -> 480p -> 360p)
            sorted_video_formats = [video_map[h] for h in sorted(video_map.keys(), reverse=True)]

            # Mark top format as recommended if no 1080p present
            if sorted_video_formats and not any(v.get('recommended') for v in sorted_video_formats):
                sorted_video_formats[0]['recommended'] = True

            # Sort audio formats by bitrate descending
            sorted_audio_formats = sorted(audio_list, key=lambda a: a['abr'], reverse=True)
            if not sorted_audio_formats:
                sorted_audio_formats = [
                    {'id': 'bestaudio', 'label': 'MP3 High Quality', 'bitrate': '320 kbps', 'size': format_size(duration_sec * 40000) or '8 MB', 'ext': 'mp3', 'qualityLabel': '320 kbps HQ', 'recommended': True}
                ]

            formatted_views = f"{view_count:,}" if view_count else "1,000,000"

            return jsonify({
                'success': True,
                'videoId': video_id or 'unknown',
                'videoUrl': clean_url,
                'title': title,
                'author': uploader,
                'duration': format_duration(duration_sec),
                'durationSeconds': duration_sec,
                'viewCount': formatted_views,
                'thumbnail': thumbnail,
                'formats': {
                    'video': sorted_video_formats,
                    'audio': sorted_audio_formats[:4],
                    'thumbnails': [
                        {'label': 'أعلى دقة Ultra HD (1080p)', 'url': thumbnail, 'quality': 'MaxRes', 'ext': 'jpg'},
                        {'label': 'دقة عالية High HD (720p)', 'url': f"https://img.youtube.com/vi/{video_id}/hqdefault.jpg", 'quality': 'HQ', 'ext': 'jpg'}
                    ]
                }
            })

    except Exception as e:
        print("yt-dlp error:", str(e))
        return jsonify({'error': f"تعذر فحص رابط يوتيوب: {str(e)}"}), 500


@app.route('/api/download', methods=['GET'])
def download():
    raw_url = request.args.get('url', '')
    format_id = request.args.get('quality', '')
    ext = request.args.get('format', 'mp4')
    direct_link = request.args.get('direct_url', '')

    video_id = extract_video_id(raw_url) or 'video'

    # Direct URL streaming / redirect
    if direct_link and direct_link.startswith('http'):
        return redirect(direct_link)

    try:
        clean_url = f"https://www.youtube.com/watch?v={video_id}"
        ydl_opts = {
            'quiet': True,
            'format': format_id if format_id else ('bestaudio/best' if ext == 'mp3' else 'bestvideo+bestaudio/best'),
        }

        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(clean_url, download=False)
            stream_url = info.get('url')
            if stream_url:
                return redirect(stream_url)

    except Exception as e:
        print("Download stream error:", str(e))
        return jsonify({'error': 'تعذر تنزيل الملف حالياً'}), 500

if __name__ == '__main__':
    print("Python yt-dlp Flask Backend Server running on http://localhost:5000")
    app.run(host='0.0.0.0', port=5000, debug=False)
