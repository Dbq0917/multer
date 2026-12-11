/* eslint-env mocha */

var assert = require('assert')
var stream = require('stream')

var multer = require('../')

var PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

// Old terminals append an extra "version" column to the upload. It may show up
// as an additional Content-Disposition parameter, an additional part header, or
// a separate text field. None of these must cause the request to be rejected.
function submit (partHeaderBlock, extraPart, cb) {
  var boundary = 'AaB03x'
  var chunks = [
    Buffer.from('--' + boundary + '\r\n'),
    Buffer.from(partHeaderBlock),
    Buffer.from('\r\n'),
    PNG_MAGIC,
    Buffer.from('\r\n')
  ]

  if (extraPart) chunks.push(Buffer.from(extraPart))
  chunks.push(Buffer.from('--' + boundary + '--\r\n'))

  var body = Buffer.concat(chunks)
  var req = new stream.PassThrough()

  req.headers = {
    'content-type': 'multipart/form-data; boundary=' + boundary,
    'content-length': body.length
  }
  req.end(body)

  // Verification stays enabled: tolerating the extra column must not loosen the
  // content-type check.
  multer({ storage: multer.memoryStorage(), verifyMimetype: true })
    .array('file')(req, null, function (err) { cb(err, req) })
}

function disposition (extra) {
  return 'Content-Disposition: form-data; name="file"; filename="a.png"' +
    extra + '\r\nContent-Type: image/png\r\n'
}

describe('Old terminal extra version column', function () {
  it('accepts a quoted version disposition parameter', function (done) {
    submit(disposition('; version="2.0"'), null, function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.files.length, 1)
      done()
    })
  })

  it('accepts an unquoted version disposition parameter', function (done) {
    submit(disposition('; version=2.0'), null, function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.files.length, 1)
      done()
    })
  })

  it('accepts several extra disposition parameters', function (done) {
    submit(disposition('; version="2.0"; build="99"; channel="field"'), null, function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.files.length, 1)
      done()
    })
  })

  it('accepts an extra part header', function (done) {
    submit(disposition('') + 'X-Terminal-Version: 2.0\r\n', null, function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.files.length, 1)
      done()
    })
  })

  it('accepts a separate version text field alongside the file', function (done) {
    var extra =
      '--AaB03x\r\n' +
      'Content-Disposition: form-data; name="version"\r\n\r\n' +
      '2.0\r\n'

    submit(disposition(''), extra, function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.files.length, 1)
      assert.strictEqual(req.body.version, '2.0')
      done()
    })
  })
})
