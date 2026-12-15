// Theory blocks still allow a silent, synthetic two-frame 80×48 VP8 clip.
module.exports = Buffer.from(require('./video-clips.json').videoOnlyWebm, 'base64');
