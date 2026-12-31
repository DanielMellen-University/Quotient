import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_POINT_LIST, pointList } from '../ui/web/app/graph-points.js'

test('QT216 keeps nested commas inside each point coordinate', () => {
  assert.deepEqual(pointList(' [ (sin(a), max(2, 3)), (0, (2 + 4)) ] '),
    ['(sin(a), max(2, 3))', '(0, (2 + 4))'])
})

test('QT216 rejects malformed lists without changing non-list grammar', () => {
  for (const source of ['(1,2)', '[]', '[(1,)]', '[(1,2,3)]', '[(1,2),]', '[(1,2], (3,4)]', '[x, y]']) {
    assert.equal(pointList(source), null, source)
  }
  assert.equal(pointList('[' + Array(MAX_POINT_LIST + 1).fill('(0,0)').join(',') + ']'), null)
  assert.equal(pointList('[' + Array(MAX_POINT_LIST).fill('(0,0)').join(',') + ']').length, MAX_POINT_LIST)
})
