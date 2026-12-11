/* eslint-env mocha */

var assert = require('assert')
var fs = require('fs')
var stream = require('stream')

var multer = require('../')
var temp = require('fs-temp')
var rimraf = require('rimraf')

// A multipart request whose filename is UTF-8 bytes with no explicit charset,
// exactly what current browsers and terminals send.
function submit (storage, cb) {
  var boundary = 'AaB03x'
  var filenameBytes = Buffer.from('台账-2026.csv', 'utf8')
  var body = Buffer.concat([
    Buffer.from('--' + boundary + '\r\n'),
    Buffer.from('Content-Disposition: form-data; name="file"; filename="'),
    filenameBytes,
    Buffer.from('"\r\nContent-Type: text/csv\r\n\r\n'),
    Buffer.from('ledger contents'),
    Buffer.from('\r\n--' + boundary + '--\r\n')
  ])
  var req = new stream.PassThrough()

  req.headers = {
    'content-type': 'multipart/form-data; boundary=' + boundary,
    'content-length': body.length
  }
  req.end(body)

  multer({ storage: storage }).single('file')(req, null, function (err) { cb(err, req) })
}

describe('UTF-8 filename default', function () {
  var uploadDir

  beforeEach(function (done) {
    temp.mkdir(function (err, dir) {
      if (err) return done(err)
      uploadDir = dir
      done()
    })
  })

  afterEach(function (done) {
    rimraf(uploadDir, done)
  })

  it('decodes a non-extended filename as UTF-8 by default', function (done) {
    submit(multer.memoryStorage(), function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.file.originalname, '台账-2026.csv')
      done()
    })
  })

  it('writes the original UTF-8 name byte-for-byte to disk', function (done) {
    var storage = multer.diskStorage({
      destination: uploadDir,
      filename: multer.diskStorage.uniqueOriginalname
    })

    submit(storage, function (err, req) {
      assert.ifError(err)

      var onDisk = fs.readdirSync(uploadDir)
      assert.strictEqual(onDisk.length, 1)
      assert.strictEqual(onDisk[0], '台账-2026.csv')

      // The stored name re-encoded to UTF-8 must equal the exact bytes the
      // client sent, with not a single byte changed.
      assert.deepStrictEqual(Buffer.from(onDisk[0], 'utf8'), Buffer.from('台账-2026.csv', 'utf8'))
      assert.strictEqual(req.file.path, require('path').join(uploadDir, '台账-2026.csv'))
      done()
    })
  })
})
