var EventEmitter = require('events').EventEmitter

function Counter () {
  EventEmitter.call(this)
  this.value = 0
}

Counter.prototype = Object.create(EventEmitter.prototype)

Counter.prototype.increment = function increment () {
  this.value++
}

Counter.prototype.decrement = function decrement () {
  if (--this.value === 0) this.emit('zero')
}

Counter.prototype.isZero = function isZero () {
  return (this.value === 0)
}

Counter.prototype.onceZero = function onceZero (fn) {
  if (this.isZero()) return fn()

  this.once('zero', fn)
}

// Counts the bytes accepted for a single request so the middleware can bound
// the whole request (all files and fields together), not just each file in
// isolation. A fresh instance is created per request inside the middleware, so
// concurrent requests never share state.
function ByteCounter (limit) {
  this.value = 0
  this.limit = typeof limit === 'number' ? limit : Infinity
}

ByteCounter.prototype.add = function add (size) {
  this.value += size
  return this.value > this.limit
}

module.exports = Counter
module.exports.ByteCounter = ByteCounter
