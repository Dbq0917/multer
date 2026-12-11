/* eslint-env mocha */

var assert = require('assert')
var fs = require('fs')
var stream = require('stream')

var multer = require('../')
var temp = require('fs-temp')
var rimraf = require('rimraf')

var PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

function request (partHeaders, content) {
  var boundary = 'AaB03x'
  var body = Buffer.concat([
    Buffer.from('--' + boundary + '\r\n'),
    Buffer.from(partHeaders),
    Buffer.from('\r\n'),
    content,
    Buffer.from('\r\n--' + boundary + '--\r\n')
  ])
  var req = new stream.PassThrough()

  req.headers = {
    'content-type': 'multipart/form-data; boundary=' + boundary,
    'content-length': body.length
  }
  req.end(body)
  return req
}

function submit (upload, partHeaders, content, cb) {
  var req = request(partHeaders, content)
  upload.single('file')(req, null, function (err) { cb(err, req) })
}

function pngPart (extraDisposition) {
  return 'Content-Disposition: form-data; name="file"; filename="a.png"' +
    (extraDisposition || '') + '\r\nContent-Type: image/png\r\n'
}

describe('MIME type verification', function () {
  it('is disabled by default and leaves behaviour unchanged', function (done) {
    var elf = Buffer.concat([Buffer.from([0x7F, 0x45, 0x4C, 0x46]), Buffer.alloc(8)])

    submit(multer({ storage: multer.memoryStorage() }), pngPart(), elf, function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.file.size, 12)
      done()
    })
  })

  it('accepts a real image whose bytes match the declared MIME type', function (done) {
    var png = Buffer.concat([PNG_MAGIC, Buffer.alloc(8)])

    submit(multer({ storage: multer.memoryStorage(), verifyMimetype: true }), pngPart(), png, function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.file.mimetype, 'image/png')
      assert.strictEqual(req.file.size, 16)
      done()
    })
  })

  var spoofs = [
    ['ELF executable', [0x7F, 0x45, 0x4C, 0x46], 'application/x-executable'],
    ['Windows PE binary', [0x4D, 0x5A], 'application/x-dosexec'],
    ['shell script', null, 'text/x-shellscript']
  ]

  spoofs.forEach(function (scenario) {
    it('rejects a ' + scenario[0] + ' declared as image/png', function (done) {
      var content = scenario[1] === null
        ? Buffer.from('#!/bin/sh\nrm -rf /\n')
        : Buffer.concat([Buffer.from(scenario[1]), Buffer.alloc(8)])

      submit(multer({ storage: multer.memoryStorage(), verifyMimetype: true }), pngPart(), content, function (err) {
        assert.ok(err, 'expected the spoofed file to be rejected')
        assert.strictEqual(err.code, 'MIME_TYPE_MISMATCH')
        assert.strictEqual(err.declaredMimetype, 'image/png')
        assert.strictEqual(err.detectedMimetype, scenario[2])
        assert.strictEqual(err.filename, 'a.png')
        done()
      })
    })
  })

  it('rejects an empty part that cannot prove its declared type', function (done) {
    submit(multer({ storage: multer.memoryStorage(), verifyMimetype: true }), pngPart(), Buffer.alloc(0), function (err) {
      assert.ok(err)
      assert.strictEqual(err.code, 'MIME_TYPE_MISMATCH')
      assert.strictEqual(err.detectedMimetype, null)
      done()
    })
  })

  it('rejects unrecognised bytes declared as a specific type', function (done) {
    submit(multer({ storage: multer.memoryStorage(), verifyMimetype: true }), pngPart(), Buffer.from('plain text body'), function (err) {
      assert.ok(err)
      assert.strictEqual(err.code, 'MIME_TYPE_MISMATCH')
      done()
    })
  })

  it('still accepts an extra version parameter on a genuine image', function (done) {
    var png = Buffer.concat([PNG_MAGIC, Buffer.alloc(8)])

    submit(
      multer({ storage: multer.memoryStorage(), verifyMimetype: true }),
      pngPart('; version="2.0"'),
      png,
      function (err, req) {
        assert.ifError(err)
        assert.strictEqual(req.file.size, 16)
        done()
      }
    )
  })

  describe('disk storage cleanup', function () {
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

    it('removes the rejected file and every earlier file in the same request', function (done) {
      var storage = multer.diskStorage({ destination: uploadDir })
      var upload = multer({ storage: storage, verifyMimetype: true })
      var boundary = 'AaB03x'
      var png = Buffer.concat([PNG_MAGIC, Buffer.alloc(8)])
      var elf = Buffer.concat([Buffer.from([0x7F, 0x45, 0x4C, 0x46]), Buffer.alloc(8)])

      function part (filename, content) {
        return Buffer.concat([
          Buffer.from('--' + boundary + '\r\n'),
          Buffer.from('Content-Disposition: form-data; name="files"; filename="' + filename + '"\r\n'),
          Buffer.from('Content-Type: image/png\r\n\r\n'),
          content,
          Buffer.from('\r\n')
        ])
      }

      var body = Buffer.concat([
        part('good.png', png),
        part('evil.png', elf),
        Buffer.from('--' + boundary + '--\r\n')
      ])
      var req = new stream.PassThrough()
      req.headers = {
        'content-type': 'multipart/form-data; boundary=' + boundary,
        'content-length': body.length
      }
      req.end(body)

      upload.array('files')(req, null, function (err) {
        assert.ok(err)
        assert.strictEqual(err.code, 'MIME_TYPE_MISMATCH')
        assert.deepStrictEqual(fs.readdirSync(uploadDir), [])
        done()
      })
    })
  })
})
