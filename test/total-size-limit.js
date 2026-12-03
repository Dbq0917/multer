/* eslint-env mocha */

var assert = require('assert')
var fs = require('fs')

var FormData = require('form-data')
var rimraf = require('rimraf')
var temp = require('fs-temp')

var multer = require('../')
var ByteCounter = require('../lib/counter').ByteCounter
var util = require('./_util')

describe('total size limit', function () {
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

  it('should accept a request whose received bytes are exactly at the limit', function (done) {
    var form = new FormData()
    var parser = multer({
      storage: multer.memoryStorage(),
      limits: { totalSize: util.fileSizeByName('small0.dat') }
    }).single('file')

    form.append('file', util.file('small0.dat'))

    util.submitForm(parser, form, function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.file.size, util.fileSizeByName('small0.dat'))
      done()
    })
  })

  it('should abort and remove the already written files once the combined size exceeds the limit', function (done) {
    var storage = multer.diskStorage({ destination: uploadDir })
    var parser = multer({
      storage: storage,
      // One file alone fits, so both files start landing on disk; together
      // they cross the request-wide cap.
      limits: { totalSize: util.fileSizeByName('small0.dat') + 10 }
    }).array('file')

    var form = new FormData()
    form.append('file', util.file('small0.dat'))
    form.append('file', util.file('small0.dat'))

    util.submitForm(parser, form, function (err) {
      assert.strictEqual(err.code, 'LIMIT_TOTAL_SIZE')
      assert.strictEqual(err.field, 'file')

      var leftover = fs.readdirSync(uploadDir)
      assert.strictEqual(leftover.length, 0, 'partial files left behind: ' + leftover.join(', '))
      done()
    })
  })

  it('should not let concurrent requests share their byte counts', function (done) {
    var perFile = util.fileSizeByName('small0.dat')
    var parser = multer({
      storage: multer.memoryStorage(),
      // Each request alone sits exactly at the cap. If their byte counters
      // leaked into one another, their combined bytes would blow past it and
      // both uploads would fail with LIMIT_TOTAL_SIZE.
      limits: { totalSize: perFile * 2 }
    }).array('file')

    function buildForm () {
      var form = new FormData()
      form.append('file', util.file('small0.dat'))
      form.append('file', util.file('small0.dat'))
      return form
    }

    var pending = 2

    function finish (err) {
      assert.ifError(err)
      if (--pending === 0) done()
    }

    // Both requests are submitted in the same tick so their parsing overlaps
    // through the same reused middleware instance.
    util.submitForm(parser, buildForm(), function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.files.length, 2)
      assert.strictEqual(req.files[0].size, perFile)
      finish(err)
    })

    util.submitForm(parser, buildForm(), function (err, req) {
      assert.ifError(err)
      assert.strictEqual(req.files.length, 2)
      assert.strictEqual(req.files[1].size, perFile)
      finish(err)
    })
  })

  it('keeps a separate running total on every ByteCounter instance', function () {
    var first = new ByteCounter(10)
    var second = new ByteCounter(10)

    assert.strictEqual(first.add(8), false)
    assert.strictEqual(second.add(5), false)
    assert.strictEqual(first.add(2), false)
    assert.strictEqual(first.value, 10)
    assert.strictEqual(second.value, 5)
    assert.strictEqual(first.add(1), true)
    assert.strictEqual(second.add(5), false)
    assert.strictEqual(first.value, 11)
    assert.strictEqual(second.value, 10)
  })

  it('rejects a non-integer totalSize through limit validation', function () {
    assert.throws(function () {
      multer({ limits: { totalSize: 1.5 } }).none()
    }, /Expected limits.totalSize to be a non-negative integer or Infinity/)
  })
})
