/* eslint-env mocha */

var assert = require('assert')
var fs = require('fs')
var path = require('path')
var stream = require('stream')

var multer = require('../')
var temp = require('fs-temp')
var rimraf = require('rimraf')

function requestWithTwoFiles (boundary, filename, first, second) {
  function part (content) {
    return Buffer.concat([
      Buffer.from('--' + boundary + '\r\n'),
      Buffer.from('Content-Disposition: form-data; name="files"; filename="' + filename + '"\r\n'),
      Buffer.from('Content-Type: text/csv\r\n\r\n'),
      content,
      Buffer.from('\r\n')
    ])
  }

  var body = Buffer.concat([
    part(first),
    part(second),
    Buffer.from('--' + boundary + '--\r\n')
  ])
  var req = new stream.PassThrough()

  req.headers = {
    'content-type': 'multipart/form-data; boundary=' + boundary,
    'content-length': body.length
  }
  req.end(body)
  return req
}

describe('DiskStorage same-name collision handling', function () {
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

  it('keeps every upload instead of overwriting same-named files', function (done) {
    var storage = multer.diskStorage({
      destination: uploadDir,
      filename: multer.diskStorage.uniqueOriginalname
    })
    var upload = multer({ storage: storage })
    var first = Buffer.from('2048-bytes-version')
    var second = Buffer.from('3072-bytes-version-longer')
    var req = requestWithTwoFiles('AaB03x', '台账.csv', first, second)

    upload.array('files')(req, null, function (err) {
      assert.ifError(err)

      // The manifest lists both parts and the directory holds both files.
      assert.strictEqual(req.files.length, 2)
      assert.deepStrictEqual(fs.readdirSync(uploadDir).sort(), ['台账 (1).csv', '台账.csv'])

      // originalname is untouched; only the stored filename is de-duplicated.
      assert.strictEqual(req.files[0].originalname, '台账.csv')
      assert.strictEqual(req.files[1].originalname, '台账.csv')
      assert.strictEqual(req.files[0].filename, '台账.csv')
      assert.strictEqual(req.files[1].filename, '台账 (1).csv')

      // Each stored file keeps its own bytes, so the two ledgers cannot be
      // handed to the wrong customer.
      assert.strictEqual(fs.statSync(path.join(uploadDir, '台账.csv')).size, first.length)
      assert.strictEqual(fs.statSync(path.join(uploadDir, '台账 (1).csv')).size, second.length)
      done()
    })
  })

  it('de-duplicates collisions independently per request', function (done) {
    function storageFor (dir) {
      return multer.diskStorage({
        destination: dir,
        filename: multer.diskStorage.uniqueOriginalname
      })
    }

    var firstReq = requestWithTwoFiles('B1', 'same.csv', Buffer.from('a'), Buffer.from('bb'))

    multer({ storage: storageFor(uploadDir) }).array('files')(firstReq, null, function (err) {
      assert.ifError(err)

      var secondReq = requestWithTwoFiles('B2', 'same.csv', Buffer.from('c'), Buffer.from('dd'))
      multer({ storage: storageFor(uploadDir) }).array('files')(secondReq, null, function (err2) {
        assert.ifError(err2)
        assert.deepStrictEqual(firstReq.files.map(function (f) { return f.filename }), ['same.csv', 'same (1).csv'])
        assert.deepStrictEqual(secondReq.files.map(function (f) { return f.filename }), ['same.csv', 'same (1).csv'])
        // Reservation state is per request, so each one starts numbering from
        // the original name rather than seeing a previous request's files.
        assert.deepStrictEqual(fs.readdirSync(uploadDir).sort(), ['same (1).csv', 'same.csv'])
        done()
      })
    })
  })

  it('inserts the counter before the file extension', function (done) {
    var storage = multer.diskStorage({
      destination: uploadDir,
      filename: multer.diskStorage.uniqueOriginalname
    })
    var upload = multer({ storage: storage })
    var req = requestWithTwoFiles('AaB03x', 'report.tar.gz', Buffer.from('a'), Buffer.from('bb'))

    upload.array('files')(req, null, function (err) {
      assert.ifError(err)
      assert.strictEqual(req.files[1].filename, 'report.tar (1).gz')
      done()
    })
  })
})
