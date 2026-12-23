/**
 * Financial safety regression tests (Section 10 Phase B).
 *
 * ISOLATED: runs against a throwaway local MongoDB replica set only. Switch and Solana RPC calls are
 * stubbed in-process, so no real payment, transfer, withdrawal or webhook is ever sent. These tests
 * verify MyArteLab's own ledger logic; they do NOT verify real provider behaviour.
 *
 * Run:
 *   npm i --no-save mongodb-memory-server   (or set MONGODB_TEST_URI to a LOCAL replica-set URI)
 *   node --test tests/
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const path = require('path');
const Module = require('module');

// ---- environment for module load (no real secrets, sandbox key prefix => sandbox corridors)
process.env.NODE_ENV = 'test';
process.env.WALLET_ENCRYPTION_KEY = process.env.WALLET_ENCRYPTION_KEY_TEST || 'x'.repeat(64);
process.env.JWT_SECRET = 'test-jwt-secret-not-used';
process.env.SWITCH_SERVICE_KEY = 'sandbox_test_service_key';
delete process.env.SWITCH_ENV;

const mongoose = require('mongoose');
const SRC = path.resolve(__dirname, '../src');

// Stub auth middleware before routes load: the test chooses the current user.
let currentUser = null;
const authPath = require.resolve(path.join(SRC, 'middleware/auth'));
const stubAuth = new Module(authPath);
stubAuth.filename = authPath;
stubAuth.loaded = true;
stubAuth.exports = {
  protect: (req, res, next) => { req.user = currentUser; next(); },
  authorize: () => (req, res, next) => next(),
  optionalAuth: (req, res, next) => { if (currentUser) req.user = currentUser; next(); }
};
require.cache[authPath] = stubAuth;

const express = require('express');
const request = require('supertest');

const User = require(path.join(SRC, 'models/User'));
const Booking = require(path.join(SRC, 'models/Booking'));
const Transaction = require(path.join(SRC, 'models/Transaction'));
const SwitchWallet = require(path.join(SRC, 'models/SwitchWallet'));
const WithdrawalTransaction = require(path.join(SRC, 'models/WithdrawalTransaction'));
const FundingTransaction = require(path.join(SRC, 'models/FundingTransaction'));
const WebhookEvent = require(path.join(SRC, 'models/WebhookEvent'));
const ledgerService = require(path.join(SRC, 'services/ledgerService'));
const bookingService = require(path.join(SRC, 'services/bookingService'));
const projectService = require(path.join(SRC, 'services/projectService'));
const Project = require(path.join(SRC, 'models/Project'));
const Application = require(path.join(SRC, 'models/Application'));
const withdrawalService = require(path.join(SRC, 'services/withdrawalService'));
const switchService = require(path.join(SRC, 'services/switchService'));
const solanaDepositService = require(path.join(SRC, 'services/solanaDepositService'));
const solanaWithdrawalService = require(path.join(SRC, 'services/solanaWithdrawalService'));
const notificationService = require(path.join(SRC, 'services/notificationService'));
const Settlement = require(path.join(SRC, 'models/Settlement'));
const settlementService = require(path.join(SRC, 'services/settlementService'));
const verificationService = require(path.join(SRC, 'services/verificationService'));

let memServer = null;

async function connect() {
  let uri = process.env.MONGODB_TEST_URI;
  if (uri) {
    const host = new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).hostname;
    if (!['127.0.0.1', 'localhost'].includes(host)) {
      throw new Error(`Refusing to run financial tests against non-local MongoDB host "${host}"`);
    }
  } else {
    const { MongoMemoryReplSet } = require('mongodb-memory-server');
    memServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    uri = memServer.getUri();
  }
  await mongoose.connect(uri, { dbName: `myartelab_financial_test_${Date.now()}` });
  await Promise.all([WithdrawalTransaction.syncIndexes(), Transaction.syncIndexes(), WebhookEvent.syncIndexes(), User.init(), Booking.init(), FundingTransaction.init(), Settlement.init()]);
}

// ---------- fixtures

const originals = {};
function stub(obj, name, fn) {
  const key = `${obj.constructor?.name}.${name}`;
  if (!originals[key]) originals[key] = { obj, name, fn: obj[name] };
  obj[name] = fn;
}
function restoreOne(obj, name) {
  const key = `${obj.constructor?.name}.${name}`;
  if (originals[key]) {
    obj[name] = originals[key].fn;
    delete originals[key];
  }
}
function restoreStubs() {
  for (const k of Object.keys(originals)) {
    const { obj, name, fn } = originals[k];
    obj[name] = fn;
    delete originals[k];
  }
}

async function makeUser({ balance = 0, pending = 0, escrow = 0, role = 'client' } = {}) {
  const _id = new mongoose.Types.ObjectId();
  await User.collection.insertOne({
    _id,
    firstName: 'Test',
    lastName: role,
    name: `Test ${role}`,
    email: `${_id}@example.test`,
    role,
    balance,
    pendingBalance: escrow,
    pendingWithdrawal: pending,
    wallet: { balance, pendingBalance: escrow, pendingWithdrawal: pending, currency: 'USDC' },
    __v: 0
  });
  return User.findById(_id);
}

async function makeAdmin(email, password, bcryptjs) {
  await User.collection.deleteOne({ email });
  await User.collection.insertOne({
    firstName: 'Admin', lastName: 'Test', name: 'Admin Test', email, role: 'creator', isEmailVerified: true, isActive: true,
    password: bcryptjs.hashSync(password, 4), loginAttempts: 0, wallet: { balance: 0, pendingBalance: 0, pendingWithdrawal: 0, currency: 'USDC' }, __v: 0
  });
}

async function makeBooking({ client, creator, amount, status = 'awaiting_payment', paymentStatus = 'pending', counterProposal = null }) {
  const now = new Date();
  return Booking.create({
    client: client._id,
    creator: creator._id,
    serviceTitle: 'Test service',
    serviceDescription: 'Test',
    category: 'photography',
    bookingId: `BKG-TEST-${crypto.randomBytes(4).toString('hex')}`,
    amount,
    platformFee: amount * 0.1,
    creatorAmount: amount * 0.9,
    currency: 'USDC',
    platformCommission: 10,
    status,
    paymentStatus,
    escrowWallet: { address: `escrow-${crypto.randomUUID()}`, balance: paymentStatus === 'paid' ? amount : 0 },
    startDate: now,
    endDate: new Date(now.getTime() + 86400000),
    counterProposal
  });
}

async function wallet(userId) {
  const u = await User.findById(userId).lean();
  return { balance: u.wallet.balance, legacyBalance: u.balance, pending: u.wallet.pendingWithdrawal ?? 0, escrow: u.wallet.pendingBalance ?? 0 };
}

async function makeWithdrawal(user, amount, { status = 'processing', reserve = true, key } = {}) {
  if (reserve) await ledgerService.reserveWithdrawalBalance(user._id, amount);
  const wd = await WithdrawalTransaction.create({
    user: user._id,
    idempotencyKey: key || crypto.randomUUID(),
    reference: crypto.randomUUID(),
    amountUsdc: amount,
    destinationCountry: 'NG',
    destinationCurrency: 'NGN',
    destinationAmount: amount * 1500,
    exchangeRate: 1500,
    payoutChannel: 'BANK',
    status,
    switchStatus: 'PROCESSING',
    reservation: { isReserved: reserve, reservedAt: new Date() }
  });
  await ledgerService.upsertWithdrawalLedgerRecord(wd, 'processing');
  return wd;
}

function walletApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/wallet', require(path.join(SRC, 'routes/walletRoutes')));
  return app;
}

function webhookApp() {
  const app = express();
  app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
  app.use('/webhooks', require(path.join(SRC, 'routes/webhookRoutes')));
  return app;
}

function signedWebhook(app, payload, headers = {}) {
  const body = JSON.stringify(payload);
  const sig = crypto.createHmac('sha256', process.env.SWITCH_SERVICE_KEY).update(body, 'utf8').digest('hex');
  let r = request(app).post('/webhooks/switch').set('Content-Type', 'application/json').set('x-switch-signature', sig);
  for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
  return r.send(body);
}

// ---------- lifecycle

before(async () => {
  await connect();
  notificationService.createNotification = async () => null;
});
after(async () => {
  restoreStubs();
  solanaWithdrawalService.stop();
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
  if (memServer) await memServer.stop();
});
beforeEach(async () => {
  restoreStubs();
  // Ledger-rule tests use accounts without a real wallet; the on-chain backing check has its own tests.
  settlementService.skipBackingCheck = true;
  settlementService.fixedNetworkFeeForTests = 0;
  const cols = await mongoose.connection.db.collections();
  await Promise.all(cols.map((c) => c.deleteMany({})));
});

// =====================================================================================
describe('Booking payment: one spendable-balance rule (no double escrow subtraction)', () => {
  it('pays from a partial balance when other escrow is already held', async () => {
    const creator = await makeUser({ role: 'creator' });
    // Deposited 100, already paid 60 into escrow for another booking: balance 40, escrow 60.
    const client = await makeUser({ balance: 40, escrow: 60 });
    await Transaction.create({ transactionId: `TXN-T-${crypto.randomUUID()}`, user: client._id, type: 'deposit', amount: 100, currency: 'USDC', status: 'completed' });
    await Transaction.create({ transactionId: `TXN-T-${crypto.randomUUID()}`, user: client._id, type: 'payment', amount: 60, currency: 'USDC', status: 'completed' });
    await makeBooking({ client, creator, amount: 60, status: 'confirmed', paymentStatus: 'paid' });
    const b = await makeBooking({ client, creator, amount: 40 });

    await bookingService.processBookingPayment(b._id, client._id); // old code: 100-60-60 = -20 -> rejected
    const w = await wallet(client._id);
    assert.equal(w.balance, 0);
    assert.equal(w.escrow, 100);
    assert.equal((await Booking.findById(b._id)).paymentStatus, 'paid');
  });

  it('multiple bookings: second payment fails cleanly when the balance runs out', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 50 });
    const b1 = await makeBooking({ client, creator, amount: 30 });
    const b2 = await makeBooking({ client, creator, amount: 30 });
    await bookingService.processBookingPayment(b1._id, client._id);
    await assert.rejects(bookingService.processBookingPayment(b2._id, client._id), /Add funds to continue/);
    const w = await wallet(client._id);
    assert.equal(w.balance, 20);
    assert.equal(w.escrow, 30);
    assert.equal((await Booking.findById(b2._id)).paymentStatus, 'pending');
  });

  it('funds reserved for a withdrawal cannot be spent on a booking', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 50, pending: 30 });
    const big = await makeBooking({ client, creator, amount: 30 });
    const ok = await makeBooking({ client, creator, amount: 20 });
    await assert.rejects(bookingService.processBookingPayment(big._id, client._id), /Add funds to continue/);
    await bookingService.processBookingPayment(ok._id, client._id);
    assert.deepEqual(await wallet(client._id), { balance: 30, legacyBalance: 30, pending: 30, escrow: 20 });
  });

  it('concurrent payments cannot overspend', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 50 });
    const b1 = await makeBooking({ client, creator, amount: 30 });
    const b2 = await makeBooking({ client, creator, amount: 30 });
    const results = await Promise.allSettled([
      bookingService.processBookingPayment(b1._id, client._id),
      bookingService.processBookingPayment(b2._id, client._id)
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const w = await wallet(client._id);
    assert.equal(w.balance, 20);
    assert.equal(w.escrow, 30);
    assert.equal(await Transaction.countDocuments({ user: client._id, type: 'payment' }), 1);
  });

  it('the same booking cannot be paid twice', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 100 });
    const b = await makeBooking({ client, creator, amount: 30 });
    const results = await Promise.allSettled([
      bookingService.processBookingPayment(b._id, client._id),
      bookingService.processBookingPayment(b._id, client._id)
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await wallet(client._id)).balance, 70);
  });
});

describe('Counter-offers are never charged without acceptance', () => {
  it('blocks payment while a counter-offer is unresolved and charges nothing', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 500 });
    const b = await makeBooking({ client, creator, amount: 50, counterProposal: { amount: 200, creatorAmount: 180, platformFee: 20, proposedAt: new Date(), applied: false } });
    await assert.rejects(bookingService.processBookingPayment(b._id, client._id), (err) => err.statusCode === 409 && /counter-offer/.test(err.message));
    assert.equal((await wallet(client._id)).balance, 500);
    const fresh = await Booking.findById(b._id);
    assert.equal(fresh.amount, 50);
    assert.equal(fresh.paymentStatus, 'pending');
  });

  it('charges the counter amount only after it was accepted, and the original after it was declined', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 500 });
    const accepted = await makeBooking({ client, creator, amount: 200, counterProposal: { amount: 200, creatorAmount: 180, platformFee: 20, proposedAt: new Date(), applied: true } });
    await bookingService.processBookingPayment(accepted._id, client._id);
    assert.equal((await wallet(client._id)).balance, 300);

    const declined = await makeBooking({ client, creator, amount: 50, counterProposal: null });
    await bookingService.processBookingPayment(declined._id, client._id);
    assert.equal((await wallet(client._id)).balance, 250);
  });
});

describe('Escrow release, refund and disputes', () => {
  it('disputed escrow cannot be released or refunded, and stays out of the spendable balance', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 10, escrow: 40 });
    const b = await makeBooking({ client, creator, amount: 40, status: 'disputed', paymentStatus: 'paid' });
    await assert.rejects(bookingService.releaseFundsWithTransaction(b._id, client._id), /Deliverables must be submitted/);
    await assert.rejects(bookingService.refundBookingWithTransaction(b._id, client._id, 'test'), /Cannot refund booking with status 'disputed'/);
    assert.equal(ledgerService.getSpendableBalance(await User.findById(client._id)), 10);
    assert.equal((await wallet(creator._id)).balance, 0);
  });

  it('release is exactly-once', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 0, escrow: 100 });
    const b = await makeBooking({ client, creator, amount: 100, status: 'delivered', paymentStatus: 'paid' });
    await bookingService.releaseFundsWithTransaction(b._id, client._id);
    await assert.rejects(bookingService.releaseFundsWithTransaction(b._id, client._id));
    // Nothing is credited until the USDC is sent on-chain: the earning is on its way.
    assert.equal((await wallet(creator._id)).balance, 0);
    assert.equal(await Transaction.countDocuments({ user: creator._id, type: 'earning', status: 'processing' }), 1);
  });

  it('accepting a proposal moves the work to one booking awaiting payment, without moving money', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 500 });
    const project = await Project.create({
      title: 'Coffee logo', description: 'A clean logo and palette for a coffee shop.', category: 'graphic_design',
      budget: { min: 100, max: 300, currency: 'USDC' }, timeline: '2-weeks', clientId: client._id,
    });
    const app = await Application.create({
      projectId: project._id, creatorId: creator._id, coverLetter: 'I have designed logos for three cafes.',
      proposedBudget: { amount: 200, currency: 'USDC' }, proposedTimeline: '7 days', status: 'pending',
    });
    const { booking } = await projectService.acceptApplicationWithTransaction(app._id, client._id);
    const saved = await Booking.findById(booking._id).lean();
    assert.equal(saved.status, 'awaiting_payment');
    assert.equal(saved.paymentStatus, 'pending');
    assert.equal(saved.amount, 200);
    assert.equal(saved.creatorAmount, 180);
    assert.equal(String(saved.client), String(client._id));
    assert.equal(String(saved.creator), String(creator._id));
    const after = await Project.findById(project._id).lean();
    assert.equal(after.status, 'booked');
    assert.equal(String(after.booking), String(booking._id));
    assert.equal((await Application.findById(app._id)).status, 'accepted');
    // No money moved; the client pays through the booking.
    assert.equal((await wallet(client._id)).balance, 500);
    // A repeat is refused and never creates a second booking; the old project payment path is closed.
    await assert.rejects(projectService.acceptApplicationWithTransaction(app._id, client._id));
    assert.equal(await Booking.countDocuments({ client: client._id }), 1);
    await assert.rejects(projectService.processProjectPayment(project._id, client._id));
    assert.equal((await wallet(client._id)).balance, 500);
  });

  it('project release is exactly-once and completes the project', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 0, escrow: 150 });
    const project = await Project.create({
      title: 'Launch video', description: 'A two minute launch highlight video.', category: 'videography',
      budget: { min: 100, max: 200, currency: 'USDC' }, timeline: '1-month', clientId: client._id,
      selectedCreatorId: creator._id, status: 'delivered', paymentStatus: 'paid', acceptedAmount: 150,
    });
    // As processProjectPayment leaves it: the split is taken from the accepted quote, not the budget cap.
    await Project.updateOne({ _id: project._id }, { $set: { platformFee: 15, creatorAmount: 135 } });
    await Application.create({
      projectId: project._id, creatorId: creator._id, coverLetter: 'I edit launch videos every month.',
      proposedBudget: { amount: 150, currency: 'USDC' }, proposedTimeline: '10 days', status: 'accepted',
    });
    await projectService.releaseFundsWithTransaction(project._id, client._id);
    const after = await Project.findById(project._id);
    assert.equal(after.status, 'completed');
    assert.equal(after.paymentStatus, 'released');
    await assert.rejects(projectService.releaseFundsWithTransaction(project._id, client._id), /already released/);
    assert.equal((await wallet(creator._id)).balance, 0);
    assert.equal((await wallet(client._id)).escrow, 0);
    assert.equal(await Transaction.countDocuments({ user: creator._id, type: 'earning', status: 'processing' }), 1);
    assert.equal((await Settlement.findOne({ key: `project:${project._id}` })).creatorCredited, false);
  });

  it('refund is exactly-once', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 0, escrow: 100 });
    const b = await makeBooking({ client, creator, amount: 100, status: 'in_progress', paymentStatus: 'paid' });
    await bookingService.refundBookingWithTransaction(b._id, client._id, 'test');
    await assert.rejects(bookingService.refundBookingWithTransaction(b._id, client._id, 'test'), /not paid/);
    assert.equal((await wallet(client._id)).balance, 100);
    assert.equal(await Transaction.countDocuments({ user: client._id, type: 'refund' }), 1);
  });

  it('a refund whose client credit does not apply is aborted instead of marking the booking refunded', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 0, escrow: 100 });
    const b = await makeBooking({ client, creator, amount: 100, status: 'in_progress', paymentStatus: 'paid' });
    const realFOU = User.findOneAndUpdate.bind(User);
    let intercepted = false;
    stub(User, 'findOneAndUpdate', function (filter, ...rest) {
      if (!intercepted && filter && filter.__v !== undefined) {
        intercepted = true;
        return realFOU({ ...filter, __v: -1 }, ...rest); // simulate a concurrent change to the client doc
      }
      return realFOU(filter, ...rest);
    });
    await assert.rejects(bookingService.refundBookingWithTransaction(b._id, client._id, 'test'), /Something changed while refunding/);
    restoreStubs();
    const fresh = await Booking.findById(b._id);
    assert.equal(fresh.paymentStatus, 'paid');
    assert.equal(await Transaction.countDocuments({ user: client._id, type: 'refund' }), 0);
  });
});

describe('Escrow must really be held before it moves', () => {
  it('release is refused when the client escrow does not hold the amount (no payout from free balance)', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 50, escrow: 0 });
    const b = await makeBooking({ client, creator, amount: 20, status: 'delivered', paymentStatus: 'paid' });
    await assert.rejects(bookingService.releaseFundsWithTransaction(b._id, client._id), /not fully held in escrow/);
    assert.equal((await wallet(creator._id)).balance, 0);
    assert.deepEqual(await wallet(client._id), { balance: 50, legacyBalance: 50, pending: 0, escrow: 0 });
    assert.equal(await Settlement.countDocuments({}), 0);
    assert.equal((await Booking.findById(b._id)).fundsReleased, false);
  });

  it('manual refund is refused when the escrow is not held', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 5, escrow: 0 });
    const b = await makeBooking({ client, creator, amount: 20, status: 'in_progress', paymentStatus: 'paid' });
    await assert.rejects(bookingService.refundBookingWithTransaction(b._id, client._id, 'test'), /not held in escrow/);
    assert.equal((await wallet(client._id)).balance, 5);
    assert.equal((await Booking.findById(b._id)).paymentStatus, 'paid');
  });

  it('auto-refund returns escrow once, and never when escrow is not held', async () => {
    const escrowMonitoringService = require(path.join(SRC, 'services/escrowMonitoringService'));
    const creator = await makeUser({ role: 'creator' });
    const good = await makeUser({ balance: 0, escrow: 30 });
    const broken = await makeUser({ balance: 0, escrow: 0 });
    const b1 = await makeBooking({ client: good, creator, amount: 30, status: 'in_progress', paymentStatus: 'paid' });
    const b2 = await makeBooking({ client: broken, creator, amount: 30, status: 'in_progress', paymentStatus: 'paid' });
    await escrowMonitoringService.refundBooking(b1);
    await escrowMonitoringService.refundBooking(b1);
    await escrowMonitoringService.refundBooking(b2);
    assert.deepEqual(await wallet(good._id), { balance: 30, legacyBalance: 30, pending: 0, escrow: 0 });
    assert.equal((await wallet(broken._id)).balance, 0);
    assert.equal((await Booking.findById(b2._id)).paymentStatus, 'paid');
    assert.equal(await Transaction.countDocuments({ user: good._id, type: 'refund' }), 1);
  });

  it('heldOnChain counts escrow, withdrawals in flight and unsent settlements', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 10, escrow: 7, pending: 2 });
    await Settlement.create({ key: `t-${crypto.randomUUID()}`, kind: 'booking', ref: new mongoose.Types.ObjectId(), client: client._id, creator: creator._id, amount: 5, creatorAmount: 4.5, platformFee: 0.5, status: 'creator_sent', creatorTransfer: { sentAt: new Date(), amount: 4.5 } });
    assert.equal(Number((await settlementService.heldOnChain(client._id)).toFixed(6)), 9.5);
  });
});

describe('The person making the transaction pays the network fee, quoted by the system', () => {
  it('booking: client pays price + quoted fee; creator gets 90%, MyArteLab 10%; refund returns both', async () => {
    settlementService.fixedNetworkFeeForTests = 0.1; // per transfer: creator share + MyArteLab fee
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 100 });
    const b = await makeBooking({ client, creator, amount: 50 });
    await bookingService.processBookingPayment(b._id, client._id);
    assert.deepEqual(await wallet(client._id), { balance: 49.8, legacyBalance: 49.8, pending: 0, escrow: 50.2 });
    assert.equal((await Booking.findById(b._id)).networkFee, 0.2);
    // Like a Solana wallet: the fee is inside the same payment transaction, not a separate row.
    assert.equal(await Transaction.countDocuments({ user: client._id, type: 'network_fee' }), 0);
    const pays = await Transaction.find({ user: client._id, type: 'payment' });
    assert.equal(pays.length, 1);
    assert.deepEqual([pays[0].amount, pays[0].networkFee], [50, 0.2]);
    assert.equal((await ledgerService.calculateAuthoritativeBalance(client._id)).totalDebits, 50.2);

    await Booking.updateOne({ _id: b._id }, { $set: { status: 'delivered' } });
    await bookingService.releaseFundsWithTransaction(b._id, client._id);
    assert.equal((await wallet(client._id)).escrow, 0);
    assert.equal((await wallet(creator._id)).balance, 0); // credited when the transfer is sent
    const st = await Settlement.findOne({ key: `booking:${b._id}` });
    assert.deepEqual([st.creatorAmount, st.platformFee, st.networkFee], [45, 5, 0.2]);
    assert.equal(Number((await settlementService.heldOnChain(client._id)).toFixed(6)), 50.2);

    const b2 = await makeBooking({ client, creator, amount: 20 });
    await bookingService.processBookingPayment(b2._id, client._id);
    assert.equal((await wallet(client._id)).balance, 29.6);
    await Booking.updateOne({ _id: b2._id }, { $set: { status: 'in_progress' } });
    await bookingService.refundBookingWithTransaction(b2._id, client._id, 'test');
    assert.deepEqual(await wallet(client._id), { balance: 49.8, legacyBalance: 49.8, pending: 0, escrow: 0 });
  });

  it('the history balances: deposit - (amount + network fee) + refunds = wallet balance', async () => {
    settlementService.fixedNetworkFeeForTests = 0.0731;
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 100 });
    await Transaction.create({ transactionId: `TXN-DEP-${crypto.randomUUID()}`, user: client._id, type: 'deposit', amount: 100, currency: 'USDC', status: 'completed' });
    const paid = await makeBooking({ client, creator, amount: 25 });
    await bookingService.processBookingPayment(paid._id, client._id);
    const refunded = await makeBooking({ client, creator, amount: 10 });
    await bookingService.processBookingPayment(refunded._id, client._id);
    await Booking.updateOne({ _id: refunded._id }, { $set: { status: 'in_progress' } });
    await bookingService.refundBookingWithTransaction(refunded._id, client._id, 'test');
    await verificationService.subscribe(client._id);

    const w = await wallet(client._id);
    const ledger = await ledgerService.calculateAuthoritativeBalance(client._id);
    // 100 - (25 + 0.1462) - 1 = 73.8538 (the refunded booking returned price and fee exactly; verification is exactly 1)
    assert.equal(w.balance, 73.8538);
    assert.equal(ledger.calculatedBalance, Math.round(w.balance * 100) / 100);
    const rows = await Transaction.find({ user: client._id, status: 'completed' }).lean();
    const signed = rows.reduce((sum, t) => sum + (['deposit', 'refund'].includes(t.type) ? t.amount : -(t.amount + (t.networkFee || 0))), 0);
    assert.equal(Math.round(signed * 1e6) / 1e6, w.balance);
    assert.equal(rows.filter((t) => t.type === 'network_fee').length, 0);
  });

  it('refuses to charge when Switch cannot quote the fee, and charges nothing', async () => {
    settlementService.fixedNetworkFeeForTests = undefined;
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 100 });
    await SwitchWallet.collection.insertOne({ user: client._id, switchWalletId: 'a'.repeat(24), solanaAddress: '6'.repeat(44) });
    stub(switchService, 'estimateWalletFee', async () => { throw new Error('switch down'); });
    const b = await makeBooking({ client, creator, amount: 50 });
    await assert.rejects(bookingService.processBookingPayment(b._id, client._id), /Couldn't get the network fee/);
    assert.deepEqual(await wallet(client._id), { balance: 100, legacyBalance: 100, pending: 0, escrow: 0 });
    assert.equal((await Booking.findById(b._id)).paymentStatus, 'pending');
  });

  it('the fee is whatever Switch quotes, not a fixed number', async () => {
    settlementService.fixedNetworkFeeForTests = undefined;
    const client = await makeUser({ balance: 100 });
    await SwitchWallet.collection.insertOne({ user: client._id, switchWalletId: 'f'.repeat(24), solanaAddress: '5'.repeat(44) });
    stub(switchService, 'estimateWalletFee', async () => ({ estimated_fee: 0.0731 }));
    switchService._feeCache = {};
    assert.equal(await settlementService.quoteNetworkFee(client._id, [45, 5]), 0.1462);
  });

  it('GET /api/wallet/network-fee quotes the exact fee the payment will charge', async () => {
    settlementService.fixedNetworkFeeForTests = 0.1;
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 100 });
    const b = await makeBooking({ client, creator, amount: 50 });
    currentUser = await User.findById(client._id);
    const res = await request(walletApp()).get(`/api/wallet/network-fee?for=booking&id=${b._id}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.data, { amount: 50, networkFee: 0.2, total: 50.2, currency: 'USDC' });
    // Someone else's booking is not quoted.
    currentUser = await User.findById(creator._id);
    assert.equal((await request(walletApp()).get(`/api/wallet/network-fee?for=booking&id=${b._id}`)).status, 404);
    // Same amount the payment then charges.
    await bookingService.processBookingPayment(b._id, client._id);
    assert.equal((await wallet(client._id)).balance, 49.8);
  });

  it('verification: the user pays exactly 1 USDC; the network cost comes out of what MyArteLab receives', async () => {
    settlementService.fixedNetworkFeeForTests = 0.1;
    const u = await makeUser({ balance: 5 });
    await verificationService.subscribe(u._id);
    assert.equal((await wallet(u._id)).balance, 4);
    const vtx = await Transaction.findOne({ user: u._id, type: 'verification' });
    assert.deepEqual([vtx.amount, vtx.networkFee, vtx.status], [1, 0, 'completed']);
    assert.equal(await Transaction.countDocuments({ user: u._id, type: 'network_fee' }), 0);
    const s2 = await Settlement.findOne({ kind: 'verification' });
    // Exactly 1 USDC leaves the user's wallet on-chain: 0.9 to MyArteLab + the 0.1 network cost.
    assert.deepEqual([s2.creatorAmount, s2.platformFee, s2.networkFee], [0, 0.9, 0.1]);
    assert.equal(await settlementService.owedFrom(u._id), 1);

    // A user with exactly 1 USDC can pay.
    const exact = await makeUser({ balance: 1 });
    await verificationService.subscribe(exact._id);
    assert.equal((await wallet(exact._id)).balance, 0);
  });
});

describe('GET /api/wallet is read-only and ledger-based', () => {
  it('does not overwrite ledger balances with the on-chain balance (creator earnings survive)', async () => {
    const creator = await makeUser({ role: 'creator', balance: 90 });
    await SwitchWallet.collection.insertOne({ user: creator._id, switchWalletId: 'a'.repeat(24), solanaAddress: '7'.repeat(44) });
    stub(switchService, 'getWalletBalance', async () => ({ isLive: true, balance: 0, providerStatus: 'live' }));
    stub(switchService, 'resolveWalletSourceAsset', async () => ({ asset: 'solana:usdc', balance: 0 }));
    stub(switchService, 'getNetworkTransferFee', async () => 0.1);
    currentUser = await User.findById(creator._id);
    const res = await request(walletApp()).get('/api/wallet');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.wallet.availableBalance, 90);
    assert.equal(res.body.data.wallet.providerBalance, 0);
    assert.equal(res.body.data.wallet.balanceSource, 'ledger');
    assert.equal((await wallet(creator._id)).balance, 90); // old code wrote 0 here
  });

  it('does not truncate sub-cent balances on read when the provider is unavailable', async () => {
    const client = await makeUser({ balance: 10.123456 });
    currentUser = await User.findById(client._id);
    stub(switchService, 'getOrCreateUserWallet', async () => { throw new Error('offline'); });
    const res = await request(walletApp()).get('/api/wallet');
    assert.equal(res.status, 200);
    assert.equal((await wallet(client._id)).balance, 10.123456);
  });

  it('reports disputed escrow as protected and reconciles escrow against booking records', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 5, escrow: 70, pending: 2 });
    await makeBooking({ client, creator, amount: 30, status: 'in_progress', paymentStatus: 'paid' });
    await makeBooking({ client, creator, amount: 40, status: 'disputed', paymentStatus: 'paid' });
    stub(switchService, 'getOrCreateUserWallet', async () => { throw new Error('offline'); });
    currentUser = await User.findById(client._id);
    const w = (await request(walletApp()).get('/api/wallet')).body.data.wallet;
    assert.equal(w.escrowBalance, 70);
    assert.equal(w.disputedEscrowBalance, 40);
    assert.equal(w.escrowReconciled, true);
    assert.equal(w.availableBalance, 3);
    assert.equal(w.pendingWithdrawal, 2);
  });

  it('GET /reconcile reports without changing balances', async () => {
    const client = await makeUser({ balance: 99 });
    await Transaction.create({ transactionId: `TXN-T-${crypto.randomUUID()}`, user: client._id, type: 'deposit', amount: 50, currency: 'USDC', status: 'completed' });
    currentUser = await User.findById(client._id);
    const res = await request(walletApp()).get('/api/wallet/reconcile');
    assert.equal(res.body.data.ledger.calculatedBalance, 50);
    assert.equal(res.body.data.ledger.matchesStoredBalance, false);
    assert.equal((await wallet(client._id)).balance, 99);
  });
});

describe('Bank withdrawals: settlement, failure, reversal, reservations, history', () => {
  it('settles exactly once and the pending history row becomes completed', async () => {
    const user = await makeUser({ balance: 100 });
    const wd = await makeWithdrawal(user, 40);
    assert.equal((await Transaction.findOne({ reference: wd.reference })).status, 'processing');
    await Promise.all([ledgerService.settleCompletedWithdrawal(wd), ledgerService.settleCompletedWithdrawal(wd)]);
    await ledgerService.settleCompletedWithdrawal(wd);
    assert.deepEqual(await wallet(user._id), { balance: 60, legacyBalance: 60, pending: 0, escrow: 0 });
    const rows = await Transaction.find({ reference: wd.reference });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'completed');
  });

  it('a bank withdrawal settles amount + network fee in ONE history row, and the ledger matches', async () => {
    const user = await makeUser({ balance: 100 });
    await Transaction.create({ transactionId: `TXN-T-${crypto.randomUUID()}`, user: user._id, type: 'deposit', amount: 100, currency: 'USDC', status: 'completed' });
    await ledgerService.reserveWithdrawalBalance(user._id, 40.0731);
    const wd = await makeWithdrawal(user, 40, { reserve: false });
    await WithdrawalTransaction.updateOne({ _id: wd._id }, { $set: { networkFeeUsdc: 0.0731, 'reservation.isReserved': true } });
    await ledgerService.settleCompletedWithdrawal(await WithdrawalTransaction.findById(wd._id));
    assert.deepEqual(await wallet(user._id), { balance: 59.9269, legacyBalance: 59.9269, pending: 0, escrow: 0 });
    const rows = await Transaction.find({ user: user._id, type: { $in: ['withdrawal', 'network_fee'] } });
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].type, rows[0].amount, rows[0].networkFee, rows[0].status], ['withdrawal', 40, 0.0731, 'completed']);
    assert.equal((await ledgerService.calculateAuthoritativeBalance(user._id)).calculatedBalance, 59.93);
  });

  it('a failed withdrawal releases only its own reservation, once', async () => {
    const user = await makeUser({ balance: 100 });
    const a = await makeWithdrawal(user, 10);
    await makeWithdrawal(user, 5);
    assert.equal((await wallet(user._id)).pending, 15);
    await Promise.all([
      ledgerService.handleFailedOrReversedWithdrawal(a, 'FAILED', 'x'),
      ledgerService.handleFailedOrReversedWithdrawal(a, 'FAILED', 'x')
    ]);
    assert.equal((await wallet(user._id)).pending, 5);
    assert.equal((await wallet(user._id)).balance, 100);
    assert.equal((await Transaction.findOne({ reference: a.reference })).status, 'failed');
  });

  it('never zeroes other reservations when asked to release more than is reserved', async () => {
    const user = await makeUser({ balance: 100, pending: 5 });
    const res = await ledgerService.releaseWithdrawalReservation(user._id, 10);
    assert.equal(res.released, false);
    assert.equal(res.anomaly, true);
    assert.equal((await wallet(user._id)).pending, 5); // old code set this to 0
  });

  it('reversal after completion credits back exactly once', async () => {
    const user = await makeUser({ balance: 100 });
    const wd = await makeWithdrawal(user, 40);
    await ledgerService.settleCompletedWithdrawal(wd);
    await Promise.all([
      ledgerService.handleFailedOrReversedWithdrawal(wd, 'REVERSED', 'bank returned'),
      ledgerService.handleFailedOrReversedWithdrawal(wd, 'REVERSED', 'bank returned')
    ]);
    assert.equal((await wallet(user._id)).balance, 100);
    assert.equal(await Transaction.countDocuments({ user: user._id, type: 'refund' }), 1);
    assert.equal((await WithdrawalTransaction.findById(wd._id)).status, 'reversed');
  });

  it('FAILED after completion is flagged for review, never auto-adjusted', async () => {
    const user = await makeUser({ balance: 100 });
    const wd = await makeWithdrawal(user, 40);
    await ledgerService.settleCompletedWithdrawal(wd);
    const r = await ledgerService.handleFailedOrReversedWithdrawal(wd, 'FAILED', 'late');
    assert.equal(r.needsReview, true);
    assert.equal((await wallet(user._id)).balance, 60);
    assert.equal((await WithdrawalTransaction.findById(wd._id)).metadata.needsReview, true);
  });

  it('COMPLETED after failure is flagged, not debited a second time', async () => {
    const user = await makeUser({ balance: 100 });
    const wd = await makeWithdrawal(user, 40);
    await ledgerService.handleFailedOrReversedWithdrawal(wd, 'FAILED', 'x');
    const r = await ledgerService.settleCompletedWithdrawal(wd);
    assert.equal(r.needsReview, true);
    assert.deepEqual(await wallet(user._id), { balance: 100, legacyBalance: 100, pending: 0, escrow: 0 });
  });

  it('simultaneous initiations with the same idempotency key create one withdrawal and one reservation', async () => {
    const user = await makeUser({ balance: 100 });
    await SwitchWallet.collection.insertOne({ user: user._id, switchWalletId: 'b'.repeat(24), solanaAddress: '8'.repeat(44) });
    stub(switchService, 'resolveWalletSourceAsset', async () => ({ asset: 'solana:usdc', balance: 1000 }));
    stub(switchService, 'getNetworkTransferFee', async () => 0.1);
    stub(switchService, 'getOfframpQuote', async () => ({ rate: 1500, destination: { amount: 30000 }, expiry: new Date(Date.now() + 60000).toISOString() }));
    let initiateCalls = 0;
    stub(switchService, 'initiateOfframp', async () => { initiateCalls++; await new Promise((r) => setTimeout(r, 50)); return { status: 'PROCESSING' }; });
    const args = { user, amount: 20, country: 'NG', currency: 'NGN', channel: 'BANK', beneficiary: { account_number: '0123456789', bank_code: '058' }, idempotencyKey: 'same-review-key' };
    const results = await Promise.allSettled([withdrawalService.initiateWithdrawal(args), withdrawalService.initiateWithdrawal(args), withdrawalService.initiateWithdrawal(args)]);
    assert.ok(results.every((r) => r.status === 'fulfilled'), JSON.stringify(results.map((r) => r.reason?.message)));
    assert.equal(await WithdrawalTransaction.countDocuments({ user: user._id }), 1);
    assert.equal(initiateCalls, 1);
    assert.equal((await wallet(user._id)).pending, 20.1); // 20 + the 0.1 network fee quoted by Switch
    assert.equal((await WithdrawalTransaction.findOne({ user: user._id })).networkFeeUsdc, 0.1);
    const row = await Transaction.findOne({ user: user._id, type: 'withdrawal' });
    assert.equal(row.status, 'processing');
    assert.deepEqual([row.amount, row.networkFee], [20, 0.1]);
  });

  it('a provider-rejected bank withdrawal is visible in history as failed and releases its reservation', async () => {
    const user = await makeUser({ balance: 100 });
    await SwitchWallet.collection.insertOne({ user: user._id, switchWalletId: 'c'.repeat(24), solanaAddress: '9'.repeat(44) });
    stub(switchService, 'resolveWalletSourceAsset', async () => ({ asset: 'solana:usdc', balance: 1000 }));
    stub(switchService, 'getNetworkTransferFee', async () => 0.1);
    stub(switchService, 'getOfframpQuote', async () => ({ rate: 1500, destination: { amount: 30000 } }));
    stub(switchService, 'initiateOfframp', async () => { const e = new Error('Invalid account'); e.status = 422; throw e; });
    await assert.rejects(withdrawalService.initiateWithdrawal({ user, amount: 20, country: 'NG', currency: 'NGN', beneficiary: { account_number: '1', bank_code: '058' }, idempotencyKey: 'k1' }), /Invalid account/);
    assert.equal((await wallet(user._id)).pending, 0);
    const row = await Transaction.findOne({ user: user._id, type: 'withdrawal' });
    assert.equal(row.status, 'failed');
  });
});

describe('Direct Solana withdrawals', () => {
  const ADDR = '9'.repeat(44);
  const HASH = '5'.repeat(88);
  async function setup(balance = 100) {
    const user = await makeUser({ balance });
    await SwitchWallet.collection.insertOne({ user: user._id, switchWalletId: 'd'.repeat(24), solanaAddress: '7'.repeat(44) });
    stub(switchService, 'getNetworkTransferFee', async () => 0.1);
    return { user, switchWallet: await SwitchWallet.findOne({ user: user._id }) };
  }
  function rpc({ status = null, verifyAmount = 25 } = {}) {
    stub(solanaDepositService, '_callRpc', async (method) => {
      if (method === 'getSignatureStatuses') return { value: [status] };
      throw new Error(`unexpected rpc ${method}`);
    });
    stub(solanaDepositService, 'verifyTransactionOnChain', async () => ({ verified: true, amountUsdc: verifyAmount, slot: 123 }));
  }

  it('refuses without a Switch wallet and deducts nothing', async () => {
    const user = await makeUser({ balance: 100 });
    await assert.rejects(solanaWithdrawalService.submit({ userId: user._id, amount: 25, solanaAddress: ADDR, switchWallet: null }), /aren't available for this account/);
    assert.deepEqual(await wallet(user._id), { balance: 100, legacyBalance: 100, pending: 0, escrow: 0 });
  });

  it('submission reserves but does not debit; finalized on-chain confirmation settles exactly once', async () => {
    const { user, switchWallet } = await setup();
    stub(switchService, 'transferFunds', async () => ({ transaction_hash: HASH }));
    rpc({ status: { confirmationStatus: 'confirmed', err: null } });
    const { tx } = await solanaWithdrawalService.submit({ userId: user._id, amount: 25, solanaAddress: ADDR, switchWallet, idempotencyKey: 'k' });
    assert.equal(tx.status, 'processing');
    assert.deepEqual(await wallet(user._id), { balance: 100, legacyBalance: 100, pending: 25.1, escrow: 0 });

    rpc({ status: { confirmationStatus: 'finalized', err: null } });
    await Promise.all([solanaWithdrawalService.confirm(tx._id), solanaWithdrawalService.confirm(tx._id)]);
    await solanaWithdrawalService.confirm(tx._id);
    const done = await Transaction.findById(tx._id);
    assert.equal(done.status, 'completed');
    assert.ok(done.metadata.networkConfirmedAt);
    // The user pays the network fee: 25 sent + 0.1 fee, inside the same withdrawal transaction, charged once.
    assert.deepEqual(await wallet(user._id), { balance: 74.9, legacyBalance: 74.9, pending: 0, escrow: 0 });
    assert.deepEqual([done.amount, done.networkFee], [25, 0.1]);
    assert.equal(await Transaction.countDocuments({ user: user._id, type: 'network_fee' }), 0);
  });

  it('an on-chain failure releases the reservation and debits nothing', async () => {
    const { user, switchWallet } = await setup();
    stub(switchService, 'transferFunds', async () => ({ transaction_hash: HASH }));
    rpc({ status: null });
    const { tx } = await solanaWithdrawalService.submit({ userId: user._id, amount: 25, solanaAddress: ADDR, switchWallet, idempotencyKey: 'k' });
    rpc({ status: { confirmationStatus: 'finalized', err: { InstructionError: [0, 'Custom'] } } });
    await solanaWithdrawalService.confirm(tx._id);
    assert.equal((await Transaction.findById(tx._id)).status, 'failed');
    assert.deepEqual(await wallet(user._id), { balance: 100, legacyBalance: 100, pending: 0, escrow: 0 });
  });

  it('a finalized transfer that does not match the amount is flagged and stays reserved', async () => {
    const { user, switchWallet } = await setup();
    stub(switchService, 'transferFunds', async () => ({ transaction_hash: HASH }));
    rpc({ status: { confirmationStatus: 'finalized', err: null }, verifyAmount: 1 });
    const { tx } = await solanaWithdrawalService.submit({ userId: user._id, amount: 25, solanaAddress: ADDR, switchWallet, idempotencyKey: 'k' });
    const fresh = await Transaction.findById(tx._id);
    assert.equal(fresh.status, 'processing');
    assert.equal(fresh.metadata.needsReview, true);
    assert.equal((await wallet(user._id)).pending, 25.1);
    assert.equal((await wallet(user._id)).balance, 100);
  });

  it('refuses when Switch cannot quote the network fee, and reserves nothing', async () => {
    const { user, switchWallet } = await setup();
    stub(switchService, 'estimateWalletFee', async () => { throw new Error('switch down'); });
    restoreOne(switchService, 'getNetworkTransferFee');
    let sent = 0;
    stub(switchService, 'transferFunds', async () => { sent++; return { transaction_hash: HASH }; });
    await assert.rejects(solanaWithdrawalService.submit({ userId: user._id, amount: 25, solanaAddress: ADDR, switchWallet, idempotencyKey: 'nf' }), /Couldn't get the network fee/);
    assert.equal(sent, 0);
    assert.deepEqual(await wallet(user._id), { balance: 100, legacyBalance: 100, pending: 0, escrow: 0 });
  });

  it('a definite provider rejection fails and releases; an unknown outcome stays reserved for review', async () => {
    const { user, switchWallet } = await setup();
    stub(switchService, 'transferFunds', async () => { const e = new Error('Bad recipient'); e.status = 400; throw e; });
    await assert.rejects(solanaWithdrawalService.submit({ userId: user._id, amount: 25, solanaAddress: ADDR, switchWallet, idempotencyKey: 'a' }), /Bad recipient/);
    assert.equal((await wallet(user._id)).pending, 0);
    assert.equal((await Transaction.findOne({ 'metadata.idempotencyKey': 'a' })).status, 'failed');

    stub(switchService, 'transferFunds', async () => { throw new Error('Switch API request timed out after 25 seconds'); });
    const { tx, outcomeUnknown } = await solanaWithdrawalService.submit({ userId: user._id, amount: 25, solanaAddress: ADDR, switchWallet, idempotencyKey: 'b' });
    assert.equal(outcomeUnknown, true);
    assert.equal(tx.status, 'processing');
    assert.equal(tx.metadata.needsReview, true);
    assert.deepEqual(await wallet(user._id), { balance: 100, legacyBalance: 100, pending: 25.1, escrow: 0 });
  });

  it('simultaneous requests with one idempotency key send one transfer', async () => {
    const { user, switchWallet } = await setup();
    let transfers = 0;
    stub(switchService, 'transferFunds', async () => { transfers++; await new Promise((r) => setTimeout(r, 50)); return { transaction_hash: HASH }; });
    rpc({ status: null });
    const args = { userId: user._id, amount: 25, solanaAddress: ADDR, switchWallet, idempotencyKey: 'one-review' };
    const results = await Promise.allSettled([solanaWithdrawalService.submit(args), solanaWithdrawalService.submit(args), solanaWithdrawalService.submit(args)]);
    assert.ok(results.every((r) => r.status === 'fulfilled'), JSON.stringify(results.map((r) => r.reason?.message)));
    assert.equal(transfers, 1);
    assert.equal(await Transaction.countDocuments({ user: user._id, type: 'withdrawal' }), 1);
    assert.equal((await wallet(user._id)).pending, 25.1);
  });
});

describe('Switch webhooks', () => {
  async function funding(user, extra = {}) {
    return FundingTransaction.create({
      user: user._id,
      idempotencyKey: crypto.randomUUID(),
      reference: crypto.randomUUID(),
      fiatAmount: 15000,
      fiatCurrency: 'NGN',
      quotedUsdcAmount: 10,
      quoteRate: 1500,
      country: 'NG',
      channel: 'BANK',
      destinationAddress: '7'.repeat(44),
      status: 'pending',
      ...extra
    });
  }

  it('rejects an invalid signature', async () => {
    const res = await request(webhookApp()).post('/webhooks/switch').set('x-switch-signature', 'bad').send({ reference: 'x', status: 'COMPLETED' });
    assert.equal(res.status, 401);
  });

  it('credits a completed deposit once; an identical redelivery is acknowledged as duplicate', async () => {
    const user = await makeUser({ balance: 0 });
    const f = await funding(user);
    const app = webhookApp();
    const payload = { reference: f.reference, status: 'COMPLETED', type: 'ONRAMP' };
    assert.equal((await signedWebhook(app, payload)).status, 200);
    const again = await signedWebhook(app, payload);
    assert.equal(again.status, 200);
    assert.equal(again.body.duplicate, true);
    assert.equal((await wallet(user._id)).balance, 10);
  });

  it('crediting a deposit never rewrites an unrelated ledger row of the same user', async () => {
    const user = await makeUser({ balance: 0 });
    const other = await Transaction.create({ transactionId: `TXN-T-${crypto.randomUUID()}`, user: user._id, type: 'payment', amount: 7, currency: 'USDC', status: 'completed', reference: 'BOOK-PAY-1' });
    const f = await funding(user);
    await ledgerService.creditFundingDeposit(f);
    const after = await Transaction.findById(other._id);
    assert.equal(after.type, 'payment');
    assert.equal(after.amount, 7);
    const dep = await Transaction.findOne({ user: user._id, type: 'deposit' });
    assert.ok(dep, 'a deposit row is created');
    assert.equal(dep.amount, 10);
    assert.equal(dep.reference, f.reference);
  });

  it('returns a retryable 500 when processing fails, and the retry succeeds without double credit', async () => {
    const user = await makeUser({ balance: 0 });
    const f = await funding(user);
    const app = webhookApp();
    const real = ledgerService.creditFundingDeposit.bind(ledgerService);
    let fail = true;
    stub(ledgerService, 'creditFundingDeposit', async (tx) => { if (fail) { fail = false; throw new Error('db down'); } return real(tx); });
    const payload = { reference: f.reference, status: 'COMPLETED' };
    const first = await signedWebhook(app, payload);
    assert.equal(first.status, 500);
    assert.equal(first.body.retryable, true);
    assert.equal((await signedWebhook(app, payload)).status, 200);
    assert.equal((await signedWebhook(app, payload)).body.duplicate, true);
    assert.equal((await wallet(user._id)).balance, 10);
  });

  it('a failure reported after a deposit was credited is flagged, not hidden or auto-debited', async () => {
    const user = await makeUser({ balance: 0 });
    const f = await funding(user);
    const app = webhookApp();
    await signedWebhook(app, { reference: f.reference, status: 'COMPLETED' });
    await signedWebhook(app, { reference: f.reference, status: 'REVERSED', n: 2 });
    assert.equal((await wallet(user._id)).balance, 10);
    assert.equal((await FundingTransaction.findById(f._id)).metadata.needsReview, true);
    assert.equal((await Transaction.findOne({ reference: f.reference })).status, 'completed');
  });

  it('SCHEDULED and BLOCKED keep a withdrawal in flight with its reservation; REVERSED after completion refunds once', async () => {
    const user = await makeUser({ balance: 100 });
    const wd = await makeWithdrawal(user, 40, { status: 'reserved' });
    const app = webhookApp();
    await signedWebhook(app, { reference: wd.reference, status: 'SCHEDULED' });
    let fresh = await WithdrawalTransaction.findById(wd._id);
    assert.equal(fresh.status, 'processing');
    assert.equal(fresh.switchStatus, 'SCHEDULED');
    await signedWebhook(app, { reference: wd.reference, status: 'BLOCKED' });
    fresh = await WithdrawalTransaction.findById(wd._id);
    assert.equal(fresh.switchStatus, 'BLOCKED');
    assert.equal((await wallet(user._id)).pending, 40);

    await signedWebhook(app, { reference: wd.reference, status: 'COMPLETED' });
    assert.deepEqual(await wallet(user._id), { balance: 60, legacyBalance: 60, pending: 0, escrow: 0 });
    await signedWebhook(app, { reference: wd.reference, status: 'REVERSED' });
    await signedWebhook(app, { reference: wd.reference, status: 'REVERSED', retry: 1 });
    assert.equal((await wallet(user._id)).balance, 100);
    assert.equal(await Transaction.countDocuments({ user: user._id, type: 'refund' }), 1);
  });
});

// =====================================================================================
describe('Verification subscription charge uses the same spendable-balance rule', () => {
  it('does not subtract escrow twice: a client with 1 USDC spendable and escrow held can subscribe', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 1, escrow: 60 });
    await Transaction.create({ transactionId: `TXN-T-${crypto.randomUUID()}`, user: client._id, type: 'deposit', amount: 61, currency: 'USDC', status: 'completed' });
    await Transaction.create({ transactionId: `TXN-T-${crypto.randomUUID()}`, user: client._id, type: 'payment', amount: 60, currency: 'USDC', status: 'completed' });
    await makeBooking({ client, creator, amount: 60, status: 'confirmed', paymentStatus: 'paid' });

    await verificationService.subscribe(client._id); // old code: 61-60-60 < 1 -> rejected
    const w = await wallet(client._id);
    assert.equal(w.balance, 0);
    assert.equal(w.legacyBalance, 0);
    assert.equal(w.escrow, 60);
  });

  it('funds reserved for a withdrawal cannot pay for verification', async () => {
    const user = await makeUser({ balance: 5, pending: 4.5 });
    await assert.rejects(verificationService.subscribe(user._id), /Add funds to continue/);
    const w = await wallet(user._id);
    assert.equal(w.balance, 5);
    assert.equal(w.pending, 4.5);
    assert.equal(await Transaction.countDocuments({ user: user._id, type: 'verification' }), 0);
  });
});

// =====================================================================================
describe('Messages: opening a chat with anyone, privacy, no email leak', () => {
  const messagesApp = () => {
    const app = express();
    app.use(express.json());
    app.use('/api/messages', require(path.join(SRC, 'routes/messagesRoutes')));
    return app;
  };

  it('a creator can open a chat with a client (not only creators)', async () => {
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ role: 'client' });
    currentUser = await User.findById(creator._id);
    const res = await request(messagesApp()).get(`/api/messages/contact/${client._id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user._id, String(client._id));
    assert.equal(res.body.data.user.role, 'client');
    assert.equal(res.body.data.user.email, undefined);
    assert.equal((await request(messagesApp()).get('/api/messages/contact/not-an-id')).status, 404);
    assert.equal((await request(messagesApp()).get(`/api/messages/contact/${creator._id}`)).status, 400);
  });

  it('messages and conversations never include email addresses', async () => {
    const a = await makeUser({ role: 'creator' });
    const b = await makeUser({ role: 'client' });
    currentUser = await User.findById(a._id);
    const sent = await request(messagesApp()).post('/api/messages').send({ recipientId: String(b._id), content: 'Hello' });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.data.message.recipientId.email, undefined);
    currentUser = await User.findById(b._id);
    const convs = await request(messagesApp()).get('/api/messages/conversations');
    assert.equal(convs.body.data.conversations[0].otherUser.email, undefined);
    assert.equal(convs.body.data.conversations[0].otherUser.role, 'creator');
    const thread = await request(messagesApp()).get(`/api/messages/${a._id}`);
    assert.equal(thread.body.data.messages[0].senderId.email, undefined);
  });

  it('"Allow messages" off blocks strangers but not people you work with or already talk to', async () => {
    const closed = await makeUser({ role: 'creator' });
    await User.updateOne({ _id: closed._id }, { $set: { 'privacy.allowMessages': false } });
    const stranger = await makeUser({ role: 'client' });
    const bookedClient = await makeUser({ role: 'client' });
    await makeBooking({ client: bookedClient, creator: closed, amount: 10 });

    currentUser = await User.findById(stranger._id);
    const blocked = await request(messagesApp()).post('/api/messages').send({ recipientId: String(closed._id), content: 'Hi' });
    assert.equal(blocked.status, 403);

    currentUser = await User.findById(bookedClient._id);
    const ok = await request(messagesApp()).post('/api/messages').send({ recipientId: String(closed._id), content: 'About the booking' });
    assert.equal(ok.status, 201);

    // The creator writes first to the stranger: the stranger can then reply.
    currentUser = await User.findById(closed._id);
    assert.equal((await request(messagesApp()).post('/api/messages').send({ recipientId: String(stranger._id), content: 'Hello' })).status, 201);
    currentUser = await User.findById(stranger._id);
    assert.equal((await request(messagesApp()).post('/api/messages').send({ recipientId: String(closed._id), content: 'Reply' })).status, 201);
  });
});

// =====================================================================================
describe('Post comments: replies sit under the comment they answer', () => {
  const servicesApp = () => {
    const app = express();
    app.use(express.json());
    app.use('/api/services', require(path.join(SRC, 'routes/servicesRoutes')));
    app.use((err, req, res, _next) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));
    return app;
  };

  it('nests replies (a reply to a reply goes under the same comment) and notifies the person replied to', async () => {
    const creator = await makeUser({ role: 'creator' });
    await User.updateOne({ _id: creator._id }, { $push: { services: { title: 'Shoot', description: 'A photo set' } } });
    const serviceId = String((await User.findById(creator._id)).services[0]._id);
    const a = await makeUser({ role: 'client' });
    const b = await makeUser({ role: 'client' });

    currentUser = await User.findById(a._id);
    const top = await request(servicesApp()).post(`/api/services/${serviceId}/comments`).send({ text: 'Lovely' });
    assert.equal(top.status, 201);
    const topId = String(top.body.data.comment._id);

    currentUser = await User.findById(b._id);
    const reply = await request(servicesApp()).post(`/api/services/${serviceId}/comments`).send({ text: 'Agreed', parentId: topId });
    assert.equal(reply.status, 201);
    assert.equal(String(reply.body.data.comment.parentId), topId);

    currentUser = await User.findById(a._id);
    const deep = await request(servicesApp()).post(`/api/services/${serviceId}/comments`)
      .send({ text: 'Thanks', parentId: String(reply.body.data.comment._id) });
    assert.equal(String(deep.body.data.comment.parentId), topId);

    assert.equal((await request(servicesApp()).post(`/api/services/${serviceId}/comments`)
      .send({ text: 'x', parentId: String(new mongoose.Types.ObjectId()) })).status, 404);

    const list = await request(servicesApp()).get(`/api/services/${serviceId}/comments`);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.commentsCount, 3);
    assert.equal(list.body.data.comments.length, 1);
    assert.deepEqual(list.body.data.comments[0].replies.map(r => r.text), ['Agreed', 'Thanks']);

    await new Promise(r => setTimeout(r, 200));
    const Notification = require(path.join(SRC, 'models/Notification'));
    assert.equal(await Notification.countDocuments({ recipient: a._id, type: 'post_reply' }), 1);
    assert.equal(await Notification.countDocuments({ recipient: b._id, type: 'post_reply' }), 1);
  });
});

// =====================================================================================
describe('Post views: one per person, never the creator, bots or one network flooding', () => {
  const servicesApp = () => {
    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    app.use('/api/services', require(path.join(SRC, 'routes/servicesRoutes')));
    app.use((err, req, res, _next) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));
    return app;
  };
  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
  const view = (serviceId, body = {}, ip = '10.0.0.1', ua = UA) =>
    request(servicesApp()).post(`/api/services/${serviceId}/impression`).set('User-Agent', ua).set('X-Forwarded-For', ip).send(body);
  const count = async (serviceId) => (await User.findOne({ 'services._id': serviceId })).services.id(serviceId).impressionsCount;

  it('counts each signed-in person once and ignores the creator', async () => {
    const creator = await makeUser({ role: 'creator' });
    await User.updateOne({ _id: creator._id }, { $push: { services: { title: 'Shoot', description: 'A set' } } });
    const serviceId = String((await User.findById(creator._id)).services[0]._id);
    const a = await makeUser({ role: 'client' });
    const b = await makeUser({ role: 'client' });

    currentUser = await User.findById(creator._id);
    assert.equal((await view(serviceId)).body.data.counted, false);

    currentUser = await User.findById(a._id);
    const first = await view(serviceId);
    assert.equal(first.body.data.counted, true);
    assert.equal(first.body.data.impressionsCount, 1);
    // Many requests at once from the same person still count once.
    await Promise.all([view(serviceId), view(serviceId), view(serviceId)]);
    currentUser = await User.findById(b._id);
    await view(serviceId);
    assert.equal(await count(serviceId), 2);
    currentUser = null;
  });

  it('signed out: once per device, bots ignored, at most 3 devices per network', async () => {
    const creator = await makeUser({ role: 'creator' });
    await User.updateOne({ _id: creator._id }, { $push: { services: { title: 'Reel', description: 'A reel' } } });
    const serviceId = String((await User.findById(creator._id)).services[0]._id);
    currentUser = null;

    assert.equal((await view(serviceId, {})).body.data.counted, false, 'no device id');
    assert.equal((await view(serviceId, { viewerId: 'short' })).body.data.counted, false, 'bad device id');
    assert.equal((await view(serviceId, { viewerId: 'bot-device-0000000001' }, '10.0.0.9', 'Googlebot/2.1')).body.data.counted, false);

    assert.equal((await view(serviceId, { viewerId: 'device-aaaaaaaaaaaaaaaa' })).body.data.counted, true);
    assert.equal((await view(serviceId, { viewerId: 'device-aaaaaaaaaaaaaaaa' })).body.data.counted, false);
    await view(serviceId, { viewerId: 'device-bbbbbbbbbbbbbbbb' });
    await view(serviceId, { viewerId: 'device-cccccccccccccccc' });
    assert.equal((await view(serviceId, { viewerId: 'device-dddddddddddddddd' })).body.data.counted, false, 'network cap');
    assert.equal((await view(serviceId, { viewerId: 'device-dddddddddddddddd' }, '10.0.0.2')).body.data.counted, true, 'another network');
    assert.equal(await count(serviceId), 4);

    const PostView = require(path.join(SRC, 'models/PostView'));
    const rows = await PostView.find({ post: serviceId }).lean();
    assert.ok(rows.every(r => !/10\.0\.0/.test(r.ipHash || '') && !/device-/.test(r.viewerKey)), 'no raw addresses or device ids stored');
  });
});

describe('Creator sign-up: categories', () => {
  it('accepts the shown category names and stores the ids', async () => {
    const u = await makeUser({ role: 'creator' });
    const doc = await User.findById(u._id);
    doc.category = ['Photography', 'Videography & Video Editing', 'Others'];
    await doc.save();
    assert.deepEqual([...(await User.findById(u._id)).category], ['photography', 'videography', 'other']);
  });

  it('still rejects unknown categories', async () => {
    const u = await makeUser({ role: 'creator' });
    const doc = await User.findById(u._id);
    doc.category = ['Astrology'];
    await assert.rejects(doc.save(), /1 to 3 valid categories/);
  });
});

describe('Escrow auto-refund: never twice', () => {
  it('two runs at the same moment refund a stale booking once', async () => {
    const escrowMonitoringService = require(path.join(SRC, 'services/escrowMonitoringService'));
    const client = await makeUser({ balance: 0, escrow: 40 });
    const creator = await makeUser({ role: 'creator' });
    const booking = await makeBooking({ client, creator, amount: 40, status: 'in_progress', paymentStatus: 'paid' });
    await Booking.updateOne({ _id: booking._id }, { $set: { paidAt: new Date(Date.now() - 10 * 86400000) } });

    const a = await Booking.findById(booking._id);
    const b = await Booking.findById(booking._id);
    await Promise.all([escrowMonitoringService.refundBooking(a), escrowMonitoringService.refundBooking(b)]);
    await escrowMonitoringService.refundBooking(await Booking.findById(booking._id));

    const w = await wallet(client._id);
    assert.equal(w.balance, 40);
    assert.equal(w.escrow, 0);
    assert.equal(await Transaction.countDocuments({ booking: booking._id, type: 'refund' }), 1);
    const after = await Booking.findById(booking._id).lean();
    assert.equal(after.paymentStatus, 'refunded');
    assert.equal(after.status, 'cancelled');
  });
});

describe('Profile posts: a creator\'s posts load by id, slug and post id', () => {
  const servicesApp = () => {
    const app = express();
    app.use(express.json());
    app.use('/api/services', require(path.join(SRC, 'routes/servicesRoutes')));
    return app;
  };

  it('returns the creator\'s posts (ids are cast for the aggregation)', async () => {
    const creator = await makeUser({ role: 'creator' });
    await User.updateOne({ _id: creator._id }, { $set: { seoSlug: `faruq-${creator._id}` }, $push: { services: { $each: [{ title: 'One', description: 'First' }, { title: 'Two', description: 'Second' }] } } });
    const fresh = await User.findById(creator._id);
    const byId = await request(servicesApp()).get(`/api/services/feed?creatorId=${creator._id}`);
    assert.equal(byId.status, 200);
    assert.equal(byId.body.data.posts.length, 2, 'by id');
    const bySlug = await request(servicesApp()).get(`/api/services/feed?creatorId=faruq-${creator._id}`);
    assert.equal(bySlug.body.data.posts.length, 2, 'by slug');
    const one = await request(servicesApp()).get(`/api/services/feed?serviceId=${fresh.services[1]._id}`);
    assert.ok(one.body.data.posts.some((p) => String(p._id) === String(fresh.services[1]._id)), 'single post');
  });
});

describe('Posting: a client who posts becomes a creator and the post shows on their profile', () => {
  it('saves the post with a valid category', async () => {
    const client = await makeUser({ role: 'client' });
    currentUser = await User.findById(client._id);
    const app = express();
    app.use(express.json());
    app.use('/api/services', require(path.join(SRC, 'routes/servicesRoutes')));
    const res = await request(app).post('/api/services').send({ description: 'My first work', images: [] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const fresh = await User.findById(client._id);
    assert.equal(fresh.role, 'creator');
    assert.deepEqual(Array.from(fresh.category), ['other']);
    assert.equal(fresh.services.length, 1);
    await assert.doesNotReject(fresh.validate(), 'converted user is valid');
    const feed = await request(app).get(`/api/services/feed?creatorId=${client._id}`);
    assert.equal(feed.body.data.posts.length, 1);
  });
});

describe('Released escrow is paid out on-chain: creator share, then platform fee, never twice', () => {
  const FEE = 'GhRn4Ahw1yxUEn2aQvKybRoxmTokq9ep2nB2QqfNMCLC';
  const CREATOR_ADDR = '8'.repeat(44);
  async function released(amount = 100) {
    process.env.FEE_COLLECTION_WALLET = FEE;
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 0, escrow: amount });
    await SwitchWallet.collection.insertOne({ user: client._id, switchWalletId: 'c'.repeat(24), solanaAddress: '7'.repeat(44) });
    await SwitchWallet.collection.insertOne({ user: creator._id, switchWalletId: 'e'.repeat(24), solanaAddress: CREATOR_ADDR });
    const b = await makeBooking({ client, creator, amount, status: 'delivered', paymentStatus: 'paid' });
    await bookingService.releaseFundsWithTransaction(b._id, client._id);
    return { b, client, creator, key: `booking:${b._id}` };
  }
  const fee = () => stub(switchService, 'getNetworkTransferFee', async () => 0.1);

  it('sends exactly 90% to the creator and the full 10% to the profit wallet, once', async () => {
    const { key, creator } = await released(100);
    fee();
    const sent = [];
    stub(switchService, 'transferFunds', async (args) => { sent.push(args); return { transaction_hash: `h${sent.length}` }; });
    await Promise.all([settlementService.process(key), settlementService.process(key)]);
    await settlementService.process(key);
    await settlementService.runDue();
    assert.deepEqual(sent.map((t) => [t.walletId, t.recipient, t.amount]), [['c'.repeat(24), CREATOR_ADDR, 90], ['c'.repeat(24), FEE, 10]]);
    const s = await Settlement.findOne({ key });
    assert.equal(s.status, 'completed');
    assert.equal(s.creatorTransfer.hash, 'h1');
    // Credited once, only after the transfer was sent; the earning is now complete.
    assert.equal((await wallet(creator._id)).balance, 90);
    const earn = await Transaction.findOne({ user: creator._id, type: 'earning' });
    assert.equal(earn.status, 'completed');
    assert.equal(earn.transactionHash, 'h1');
    assert.equal((await ledgerService.calculateAuthoritativeBalance(creator._id)).totalCredits, 90);
  });

  it('history: an uncredited payment shows as in escrow, never as received', async () => {
    const { key, creator } = await released(100);
    fee();
    currentUser = await User.findById(creator._id);
    const app = walletApp();
    const list = async () => (await request(app).get('/api/wallet/transactions')).body.data.transactions;
    let rows = await list();
    assert.deepEqual(rows.map((t) => [t.type, t.status, t.amount]), [['escrow_incoming', 'approved', 90]]);
    stub(switchService, 'transferFunds', async () => ({ transaction_hash: 'h' }));
    await settlementService.process(key);
    rows = await list();
    assert.deepEqual(rows.map((t) => [t.type, t.status, t.amount]), [['earning', 'completed', 90]]);
  });

  it('a creator is never credited while the on-chain transfer has not gone out', async () => {
    const { key, creator } = await released(100);
    fee();
    stub(switchService, 'transferFunds', async () => { const e = new Error('On-chain execution error'); e.status = 400; throw e; });
    await settlementService.process(key);
    assert.equal((await Settlement.findOne({ key })).status, 'failed');
    assert.equal((await wallet(creator._id)).balance, 0);
    assert.equal((await Transaction.findOne({ user: creator._id, type: 'earning' })).status, 'processing');
    // Older settlements (credited at release, no flag) are never credited a second time.
    await Settlement.updateOne({ key }, { $unset: { creatorCredited: 1 }, $set: { nextAttemptAt: new Date(0) } });
    stub(switchService, 'transferFunds', async () => ({ transaction_hash: 'ok' }));
    await settlementService.process(key);
    assert.equal((await wallet(creator._id)).balance, 0);
  });

  it('the release and its settlement record commit together, and a second release records nothing', async () => {
    const { b, client } = await released(50);
    await assert.rejects(bookingService.releaseFundsWithTransaction(b._id, client._id));
    assert.equal(await Settlement.countDocuments({}), 1);
  });

  it('a refused transfer is retried later; an unknown outcome is never resent', async () => {
    const { key } = await released(100);
    fee();
    let calls = 0;
    stub(switchService, 'transferFunds', async () => { calls++; const e = new Error('Insufficient balance'); e.status = 400; throw e; });
    await settlementService.process(key);
    let s = await Settlement.findOne({ key });
    assert.equal(s.status, 'failed');
    assert.ok(s.nextAttemptAt > new Date());
    await Settlement.updateOne({ key }, { $set: { nextAttemptAt: new Date(0) } });

    stub(switchService, 'transferFunds', async () => { calls++; throw new Error('Switch API request timed out after 25 seconds'); });
    await settlementService.process(key);
    s = await Settlement.findOne({ key });
    assert.equal(s.status, 'needs_review');
    await Settlement.updateOne({ key }, { $set: { nextAttemptAt: new Date(0) } });
    await settlementService.process(key);
    await settlementService.runDue();
    assert.equal(calls, 2);
  });

  it('a creator payout that went through is not resent when the fee transfer is refused', async () => {
    const { key } = await released(100);
    fee();
    const sent = [];
    stub(switchService, 'transferFunds', async (args) => {
      sent.push(args.recipient);
      if (args.recipient === FEE && sent.length === 2) { const e = new Error('busy'); e.status = 429; throw e; }
      return { transaction_hash: 'x' };
    });
    await settlementService.process(key);
    assert.equal((await Settlement.findOne({ key })).status, 'creator_sent');
    await Settlement.updateOne({ key }, { $set: { nextAttemptAt: new Date(0) } });
    await settlementService.process(key);
    assert.deepEqual(sent, [CREATOR_ADDR, FEE, FEE]);
    assert.equal((await Settlement.findOne({ key })).status, 'completed');
  });

  it('a stopped mid-send settlement is flagged, not resent', async () => {
    const { key } = await released(100);
    await Settlement.updateOne({ key }, { $set: { status: 'processing', lockedUntil: new Date(Date.now() - 1000) } });
    let calls = 0;
    stub(switchService, 'transferFunds', async () => { calls++; return {}; });
    await settlementService.runDue();
    assert.equal((await Settlement.findOne({ key })).status, 'needs_review');
    assert.equal(calls, 0);
  });

  it('project releases are settled the same way', async () => {
    process.env.FEE_COLLECTION_WALLET = FEE;
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 0, escrow: 200 });
    const project = await Project.collection.insertOne({ title: 'P', description: 'd', clientId: client._id, selectedCreatorId: creator._id, status: 'delivered', paymentStatus: 'paid', platformCommission: 10, budget: { min: 200, max: 200, currency: 'USDC' } });
    await Application.collection.insertOne({ projectId: project.insertedId, creatorId: creator._id, status: 'accepted', proposedBudget: { amount: 200, currency: 'USDC' } });
    await projectService.releaseFundsWithTransaction(project.insertedId, client._id);
    const s = await Settlement.findOne({ key: `project:${project.insertedId}` });
    assert.ok(s, 'settlement recorded');
    assert.equal(s.creatorAmount, 180);
    assert.equal(s.platformFee, 20);
  });
});

describe('Posts: up to 10 photos and videos, only files uploaded to MyArteLab', () => {
  it('keeps order, accepts videos, caps at 10 and drops outside links', async () => {
    const creator = await makeUser({ role: 'creator' });
    currentUser = await User.findById(creator._id);
    const app = express();
    app.use(express.json());
    app.use('/api/services', require(path.join(SRC, 'routes/servicesRoutes')));
    const own = (i, ext = 'jpg') => `https://app.myartelab.com/uploads/portfolio/${i}.${ext}`;
    const media = [own(0), 'https://app.myartelab.com/uploads/videos/v.mp4', 'javascript:alert(1)', 'https://evil.test/x.jpg', ...Array.from({ length: 12 }, (_, i) => own(i + 1))];
    const res = await request(app).post('/api/services').send({ description: 'Ten items', images: media });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const saved = (await User.findById(creator._id)).services[0].images;
    assert.equal(saved.length, 10);
    assert.equal(saved[0], own(0));
    assert.equal(saved[1], 'https://app.myartelab.com/uploads/videos/v.mp4');
    assert.ok(saved.every((u) => u.includes('/uploads/')));
  });

  it('posts cannot be rewritten through the profile update (no forged likes or media)', async () => {
    const creator = await makeUser({ role: 'creator' });
    currentUser = await User.findById(creator._id);
    const app = express();
    app.use(express.json());
    app.use('/api/auth', require(path.join(SRC, 'routes/authRoutes')));
    await request(app).put('/api/auth/update-profile').send({ bio: 'Hello there', services: [{ title: 'Fake', description: 'x', likesCount: 9999 }] });
    const fresh = await User.findById(creator._id);
    assert.equal(fresh.services.length, 0);
  });
});

describe('Escrow and fees must be backed by real USDC; one arrival is never counted twice', () => {
  const live = (balance) => stub(switchService, 'getWalletBalance', async () => ({ isLive: true, balance, breakdown: [{ id: 'solana:usdc', balance }] }));
  async function client(ledger, { escrow = 0 } = {}) {
    const u = await makeUser({ balance: ledger, escrow });
    await SwitchWallet.collection.insertOne({ user: u._id, switchWalletId: crypto.randomBytes(12).toString('hex'), solanaAddress: crypto.randomBytes(16).toString('hex').replace(/[0OIl]/g, 'a').slice(0, 44).padEnd(44, 'b') });
    return u;
  }

  it('a balance with no USDC behind it cannot pay for a booking, and nothing is charged', async () => {
    settlementService.skipBackingCheck = false;
    const creator = await makeUser({ role: 'creator' });
    const c = await client(5000);
    live(3);
    const b = await makeBooking({ client: c, creator, amount: 50 });
    await assert.rejects(bookingService.processBookingPayment(b._id, c._id), /Add funds to continue/);
    assert.equal((await wallet(c._id)).balance, 5000);
    assert.equal((await Booking.findById(b._id)).paymentStatus, 'pending');
  });

  it('USDC already held in escrow or owed to a payout is not spendable twice on-chain', async () => {
    settlementService.skipBackingCheck = false;
    const creator = await makeUser({ role: 'creator' });
    const c = await client(100, { escrow: 60 });
    live(100);
    const b = await makeBooking({ client: c, creator, amount: 50 });
    await assert.rejects(bookingService.processBookingPayment(b._id, c._id), /Add funds to continue/);
    live(110);
    await bookingService.processBookingPayment(b._id, c._id);
    assert.equal((await Booking.findById(b._id)).paymentStatus, 'paid');
  });

  it('refuses (charging nothing) when the wallet balance cannot be confirmed', async () => {
    settlementService.skipBackingCheck = false;
    const creator = await makeUser({ role: 'creator' });
    const c = await client(100);
    stub(switchService, 'getWalletBalance', async () => ({ isLive: false, balance: 0 }));
    const b = await makeBooking({ client: c, creator, amount: 10 });
    await assert.rejects(bookingService.processBookingPayment(b._id, c._id), /Couldn't check your wallet/);
    assert.equal((await wallet(c._id)).balance, 100);
  });

  it('the verification fee goes to the MyArteLab wallet', async () => {
    process.env.FEE_COLLECTION_WALLET = 'GhRn4Ahw1yxUEn2aQvKybRoxmTokq9ep2nB2QqfNMCLC';
    const c = await client(5);
    await verificationService.subscribe(c._id);
    const s = await Settlement.findOne({ kind: 'verification' });
    stub(switchService, 'getNetworkTransferFee', async () => 0.1);
    const sent = [];
    stub(switchService, 'transferFunds', async (a) => { sent.push([a.recipient, a.amount]); return { transaction_hash: 'v' }; });
    await settlementService.process(s.key);
    assert.deepEqual(sent, [['GhRn4Ahw1yxUEn2aQvKybRoxmTokq9ep2nB2QqfNMCLC', 1]]);
  });

  it('the payout arriving in the creator wallet is not credited again as a deposit', async () => {
    const creator = await client(0);
    await Settlement.create({ key: 'booking:x', kind: 'booking', ref: new mongoose.Types.ObjectId(), client: new mongoose.Types.ObjectId(), creator: creator._id, amount: 100, creatorAmount: 90, platformFee: 10 });
    await User.updateOne({ _id: creator._id }, { $set: { 'wallet.balance': 90, balance: 90 } });
    const r = await solanaDepositService.verifyAndCreditDeposit(creator._id, 'S'.repeat(88), { amountUsdc: 90 });
    assert.equal(r.matched, 'internal');
    assert.equal((await wallet(creator._id)).balance, 90);
    const again = await solanaDepositService.verifyAndCreditDeposit(creator._id, 'S'.repeat(88), { amountUsdc: 90 });
    assert.equal(again.credited, false);
    assert.equal((await wallet(creator._id)).balance, 90);
  });

  it('a card/bank top-up and its on-chain delivery count once, in either order', async () => {
    for (const order of ['completed-first', 'arrival-first']) {
      const u = await client(0);
      const ref = crypto.randomUUID();
      const f = await FundingTransaction.create({ user: u._id, idempotencyKey: ref, reference: ref, country: 'NG', fiatCurrency: 'NGN', fiatAmount: 5000, channel: 'BANK', quoteRate: 1378, destinationAddress: 'D'.repeat(44), quotedUsdcAmount: 3.627485, status: 'processing' });
      if (order === 'completed-first') await ledgerService.creditFundingDeposit(f);
      await solanaDepositService.verifyAndCreditDeposit(u._id, order + 'T'.repeat(80), { amountUsdc: 3.627484 });
      if (order === 'arrival-first') await ledgerService.creditFundingDeposit(await FundingTransaction.findById(f._id));
      assert.equal((await wallet(u._id)).balance, 3.627485, order);
    }
  });

  it('an unrelated deposit is still credited once', async () => {
    const u = await client(0);
    await solanaDepositService.verifyAndCreditDeposit(u._id, 'U'.repeat(88), { amountUsdc: 25 });
    await solanaDepositService.verifyAndCreditDeposit(u._id, 'U'.repeat(88), { amountUsdc: 25 });
    assert.equal((await wallet(u._id)).balance, 25);
  });
});

describe('Analytics dashboard: owner-only sign-in, read-only numbers that add up', () => {
  const bcryptjs = require('bcryptjs');
  const jwt = require('jsonwebtoken');
  const dashApp = () => {
    const app = express();
    app.use(express.json());
    app.use('/api/analystics', require(path.join(SRC, 'routes/dashboardRoutes')));
    return app;
  };
  const OWNER = 'owner@example.test';
  const PASS = 'correct-horse-battery';
  let app;
  before(async () => {
    process.env.DASHBOARD_ADMIN_EMAILS = `${OWNER}, second-admin@example.test`;
    app = dashApp();
  });
  after(() => { delete process.env.DASHBOARD_ADMIN_EMAILS; });
  const signIn = async () => {
    await makeAdmin(OWNER, PASS, bcryptjs);
    return (await request(app).post('/api/analystics/login').send({ email: OWNER, password: PASS })).body.data.token;
  };

  it('only listed admins sign in, with their MyArteLab password; everyone else is refused', async () => {
    await makeAdmin(OWNER, PASS, bcryptjs);
    assert.equal((await request(app).post('/api/analystics/login').send({ email: OWNER, password: 'wrong' })).status, 401);
    // A real MyArteLab user with the right password, but not an admin.
    await makeAdmin('regular@example.test', PASS, bcryptjs);
    assert.equal((await request(app).post('/api/analystics/login').send({ email: 'regular@example.test', password: PASS })).status, 401);
    // Listed as admin but no account.
    assert.equal((await request(app).post('/api/analystics/login').send({ email: 'second-admin@example.test', password: PASS })).status, 401);
    assert.equal((await request(app).get('/api/analystics/overview')).status, 401);
    // A normal app session token is not a dashboard token.
    const userToken = jwt.sign({ id: new mongoose.Types.ObjectId().toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
    assert.equal((await request(app).get('/api/analystics/overview').set('Authorization', `Bearer ${userToken}`)).status, 401);
    const token = await signIn();
    assert.ok(token);
    assert.equal((await request(app).get('/api/analystics/session').set('Authorization', `Bearer ${token}`)).status, 200);
    // Removing someone from the admin list ends their session straight away.
    const saved = process.env.DASHBOARD_ADMIN_EMAILS;
    process.env.DASHBOARD_ADMIN_EMAILS = 'second-admin@example.test';
    assert.equal((await request(app).get('/api/analystics/session').set('Authorization', `Bearer ${token}`)).status, 401);
    process.env.DASHBOARD_ADMIN_EMAILS = saved;
  });

  it('overview: revenue is the 10% fee on released bookings, GMV is what clients paid', async () => {
    settlementService.fixedNetworkFeeForTests = 0;
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 100 });
    const b = await makeBooking({ client, creator, amount: 40 });
    await bookingService.processBookingPayment(b._id, client._id);
    await Booking.updateOne({ _id: b._id }, { $set: { status: 'delivered' } });
    await bookingService.releaseFundsWithTransaction(b._id, client._id);
    const res = await request(app).get('/api/analystics/overview?range=30d').set('Authorization', `Bearer ${await signIn()}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const d = res.body.data;
    assert.ok(d.money.revenue >= 4, `revenue ${d.money.revenue}`);
    assert.ok(d.money.revenueBreakdown.bookings >= 4);
    assert.ok(d.money.gmv >= 40);
    assert.ok(d.users.total >= 2);
    assert.ok(Array.isArray(d.series.signups) && Array.isArray(d.series.revenue));
  });

  it('health flags balances that do not match the ledger and paid bookings with no escrow', async () => {
    const ghost = await makeUser({ balance: 1485 }); // money with no ledger rows behind it
    const creator = await makeUser({ role: 'creator' });
    const client = await makeUser({ balance: 0, escrow: 0 });
    await makeBooking({ client, creator, amount: 25, status: 'in_progress', paymentStatus: 'paid' });
    const res = await request(app).get('/api/analystics/health').set('Authorization', `Bearer ${await signIn()}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const bad = res.body.data.balanceMismatches.find((r) => String(r.id) === String(ghost._id));
    assert.deepEqual([bad.stored, bad.ledger, bad.difference], [1485, 0, 1485]);
    const esc = res.body.data.escrowMismatches.find((r) => String(r.id) === String(client._id));
    assert.deepEqual([esc.stored, esc.expected], [0, 25]);
  });

  it('users list searches by name/email and shows wallet totals; user detail compares stored vs ledger', async () => {
    const u = await makeUser({ balance: 12 });
    const token = await signIn();
    const list = await request(app).get(`/api/analystics/users?q=${u.email}`).set('Authorization', `Bearer ${token}`);
    assert.equal(list.body.data.total, 1);
    assert.equal(list.body.data.users[0].balance, 12);
    const detail = await request(app).get(`/api/analystics/users/${u._id}`).set('Authorization', `Bearer ${token}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.wallet.matchesLedger, false);
  });

  it('a balance correction is a debit: wallet, ledger and dashboard health agree afterwards', async () => {
    const u = await makeUser({ balance: 1485 });
    await Transaction.create({ transactionId: `TXN-T-${crypto.randomUUID()}`, user: u._id, type: 'deposit', amount: 1485, currency: 'USDC', status: 'completed' });
    // Owner-approved correction: the 1485 never arrived on-chain.
    await Transaction.create({ transactionId: `TXN-ADJ-${crypto.randomUUID()}`, user: u._id, type: 'adjustment', amount: 1485, currency: 'USDC', status: 'completed', description: 'Balance correction' });
    await User.updateOne({ _id: u._id }, { $set: { 'wallet.balance': 0, balance: 0 } });
    assert.equal((await ledgerService.calculateAuthoritativeBalance(u._id)).calculatedBalance, 0);
    const res = await request(app).get('/api/analystics/health').set('Authorization', `Bearer ${await signIn()}`);
    assert.equal(res.body.data.balanceMismatches.find((r) => String(r.id) === String(u._id)), undefined);
  });

  it('opportunities, content and activity sections load', async () => {
    const token = await signIn();
    for (const p of ['projects', 'content', 'content?sort=likes', 'activity', 'overview?range=all']) {
      const r = await request(app).get(`/api/analystics/${p}`).set('Authorization', `Bearer ${token}`);
      assert.equal(r.status, 200, `${p}: ${JSON.stringify(r.body)}`);
    }
  });

  it('admin emails are off, and server errors are recorded for the dashboard instead', async () => {
    const admin = require(path.join(SRC, 'services/adminNotificationService'));
    assert.equal((await admin.notifyNewUserRegistration({ name: 'x' })).skipped, true);
    const { errorMiddleware } = require(path.join(SRC, 'utils/errorHandler'));
    const ErrorLog = require(path.join(SRC, 'models/ErrorLog'));
    const res = { status() { return this; }, json() { return this; } };
    const err = new Error('boom in test');
    await errorMiddleware(err, { method: 'GET', originalUrl: '/api/bookings/6b283a7a974bfd83575a9c07' }, res, () => {});
    await errorMiddleware(err, { method: 'GET', originalUrl: '/api/bookings/6b283a7a974bfd83575a9c08' }, res, () => {});
    const row = await ErrorLog.findOne({ message: 'boom in test' });
    assert.equal(row.count, 2);
    assert.equal(row.path, '/api/bookings/:id');
  });
});

describe('Support tickets: users open and follow tickets, the dashboard answers them', () => {
  const bcryptjs = require('bcryptjs');
  const SupportTicket = require(path.join(SRC, 'models/SupportTicket'));
  const emailService = require(path.join(SRC, 'services/emailService'));
  const OWNER = 'owner@example.test';
  const PASS = 'correct-horse-battery';
  let app;
  let sent;
  let notes;
  before(async () => {
    process.env.DASHBOARD_ADMIN_EMAILS = OWNER;
    app = express();
    app.use(express.json());
    app.use('/api/support', require(path.join(SRC, 'routes/supportRoutes')));
    app.use('/api/analystics', require(path.join(SRC, 'routes/dashboardRoutes')));
  });
  beforeEach(() => {
    sent = [];
    notes = [];
    stub(emailService, 'sendCustomEmail', async (m) => { sent.push(m); return { ok: true }; });
    stub(notificationService, 'createNotification', async (n) => { notes.push(n); return n; });
  });
  after(() => { restoreStubs(); delete process.env.DASHBOARD_ADMIN_EMAILS; });
  const owner = async () => {
    await makeAdmin(OWNER, PASS, bcryptjs);
    return `Bearer ${(await request(app).post('/api/analystics/login').send({ email: OWNER, password: PASS })).body.data.token}`;
  };
  const open = (body) => request(app).post('/api/support/tickets').send({ category: 'payments', subject: 'Deposit not showing', description: 'I sent 20 USDC an hour ago and it is not in my wallet yet.', ...body });

  it('opening a ticket gives a MAL reference, a confirmation email and a high priority for money topics', async () => {
    currentUser = await makeUser();
    const res = await open({});
    assert.equal(res.status, 201);
    const t = res.body.data.ticket;
    assert.match(t.ticketId, /^MAL-[A-Z2-9]{6}$/);
    assert.equal(t.status, 'open');
    assert.equal(t.messages.length, 1);
    assert.equal((await SupportTicket.findOne({ ticketId: t.ticketId })).priority, 'high');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, new RegExp(t.ticketId));
    assert.equal(sent[0].to, currentUser.email);
  });

  it('refuses vague tickets and unknown topics', async () => {
    currentUser = await makeUser();
    assert.equal((await open({ description: 'help' })).status, 400);
    assert.equal((await open({ subject: 'hi' })).status, 400);
    assert.equal((await open({ category: 'nope' })).status, 400);
  });

  it('a user only sees their own tickets, and never internal notes', async () => {
    const alice = await makeUser();
    currentUser = alice;
    const { ticketId } = (await open({})).body.data.ticket;
    const auth = await owner();
    await request(app).post(`/api/analystics/support/${ticketId}/note`).set('Authorization', auth).send({ body: 'Checked Switch: deposit pending.' });
    const mine = await request(app).get(`/api/support/tickets/${ticketId}`);
    assert.equal(mine.status, 200);
    assert.ok(!mine.body.data.ticket.messages.some((m) => m.body.includes('Checked Switch')));
    currentUser = await makeUser();
    assert.equal((await request(app).get(`/api/support/tickets/${ticketId}`)).status, 404);
    assert.equal((await request(app).get('/api/support/tickets')).body.data.tickets.length, 0);
  });

  it('support replies reach the user by email and notification; resolving asks for feedback; a reply reopens it', async () => {
    currentUser = await makeUser();
    const { ticketId } = (await open({})).body.data.ticket;
    const auth = await owner();
    const list = await request(app).get('/api/analystics/support').set('Authorization', auth);
    assert.ok(list.body.data.tickets.some((t) => t.ticketId === ticketId && t.unread));
    sent = [];
    const reply = await request(app).post(`/api/analystics/support/${ticketId}/reply`).set('Authorization', auth).send({ body: 'Your deposit is confirming on Switch.', status: 'awaiting_user' });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.data.ticket.status, 'awaiting_user');
    assert.ok(reply.body.data.ticket.firstResponseAt);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /^Re: /);
    assert.ok(notes.some((n) => String(n.user) === String(currentUser._id) && n.type === 'support_reply' && n.link === `/support/${ticketId}`));
    const userView = await request(app).get('/api/support/tickets');
    assert.equal(userView.body.data.unread, 1);

    // Feedback only once it is resolved.
    assert.equal((await request(app).post(`/api/support/tickets/${ticketId}/feedback`).send({ rating: 5 })).status, 409);
    await request(app).patch(`/api/analystics/support/${ticketId}`).set('Authorization', auth).send({ status: 'resolved' });
    assert.ok(sent.some((m) => /^Resolved: /.test(m.subject)));
    const fb = await request(app).post(`/api/support/tickets/${ticketId}/feedback`).send({ rating: 5, comment: 'Fast and clear' });
    assert.equal(fb.body.data.ticket.feedback.rating, 5);
    assert.equal((await request(app).post(`/api/support/tickets/${ticketId}/feedback`).send({ rating: 4 })).status, 409);

    const again = await request(app).post(`/api/support/tickets/${ticketId}/messages`).send({ body: 'Actually it is still missing.' });
    assert.equal(again.body.data.ticket.status, 'open');
    await request(app).post(`/api/support/tickets/${ticketId}/close`);
    assert.equal((await request(app).post(`/api/support/tickets/${ticketId}/messages`).send({ body: 'hello?' })).status, 409);
  });

  it('the support desk is owner-only', async () => {
    assert.equal((await request(app).get('/api/analystics/support')).status, 401);
    assert.equal((await request(app).post('/api/analystics/support/MAL-AAAAAA/reply').send({ body: 'x' })).status, 401);
  });
});

describe('Verified badges given from the dashboard', () => {
  const badges = require(path.join(SRC, 'services/badgeGrantService'));
  const BadgeGrant = require(path.join(SRC, 'models/BadgeGrant'));
  const { isUserVerified, isPermanentExpiry } = require(path.join(SRC, 'utils/verificationHelper'));
  const emailService = require(path.join(SRC, 'services/emailService'));
  let sent;
  beforeEach(() => {
    sent = [];
    stub(emailService, 'sendCustomEmail', async (m) => { sent.push(m); return { ok: true }; });
  });
  after(() => restoreStubs());
  const fresh = (id) => User.findById(id);

  it('a one-month giveaway starting today turns the badge on for exactly one calendar month and emails the user', async () => {
    const u = await makeUser({ role: 'creator' });
    const g = await badges.grant({ email: u.email, start: 'now', months: 1, by: 'admin@test' });
    const after1 = await fresh(u._id);
    assert.equal(isUserVerified(after1), true);
    assert.equal(after1.verificationSubscription.autoRenew, false);
    assert.equal(after1.verificationSubscription.source, 'grant');
    assert.equal(new Date(g.endsAt).getTime(), badges.addMonths(g.startsAt, 1).getTime());
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /verified/i);
    // One running grant at a time.
    await assert.rejects(badges.grant({ email: u.email, months: 1, by: 'admin@test' }), /already has a badge grant/);
  });

  it('a grant for a later month waits, then starts on the 1st', async () => {
    const u = await makeUser({ role: 'creator' });
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const ym = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
    const g = await badges.grant({ email: u.email, start: ym, months: 1, by: 'admin@test' });
    assert.equal(g.statusAt(now), 'scheduled');
    assert.equal(isUserVerified(await fresh(u._id)), false);
    // Told straight away when it starts, then again when it is on.
    assert.equal(sent.length, 1);
    assert.match(sent[0].html, /switches on by itself/);
    const started = await badges.applyDue(new Date(next.getTime() + 1000));
    assert.equal(started, 1);
    assert.equal(sent.length, 2);
    assert.match(sent[1].html, /gifted you the verified badge for 1 month/);
    const later = await fresh(u._id);
    assert.equal(isUserVerified(later, new Date(next.getTime() + 2000)), true);
    assert.equal(new Date(later.verificationSubscription.expiresAt).getTime(), badges.addMonths(next, 1).getTime());
    await assert.rejects(badges.grant({ email: u.email, start: '2020-01', months: 1, by: 'x' }), /already passed|already has/);
  });

  it('a permanent team badge never ends; cancelling it takes the badge away', async () => {
    const u = await makeUser({ role: 'client' });
    const g = await badges.grant({ email: u.email, permanent: true, by: 'admin@test' });
    const v = await fresh(u._id);
    assert.equal(isUserVerified(v), true);
    assert.equal(isPermanentExpiry(v.verificationSubscription.expiresAt), true);
    assert.equal(v.getPublicProfile().verificationSubscription.lifetime, true);
    await badges.cancel(g._id, 'admin@test');
    assert.equal(isUserVerified(await fresh(u._id)), false);
    assert.equal((await BadgeGrant.findById(g._id)).statusAt(), 'cancelled');
  });

  it('a giveaway for someone who already paid adds its month after the paid period; cancelling restores the paid badge', async () => {
    const u = await makeUser({ role: 'creator' });
    const paidUntil = new Date(Date.now() + 10 * 864e5);
    await User.updateOne({ _id: u._id }, { $set: { isVerified: true, verificationSubscription: { active: true, source: 'paid', subscribedAt: new Date(), expiresAt: paidUntil, autoRenew: true } } });
    const g = await badges.grant({ email: u.email, months: 1, by: 'admin@test' });
    assert.equal(new Date((await fresh(u._id)).verificationSubscription.expiresAt).getTime(), badges.addMonths(paidUntil, 1).getTime());
    await badges.cancel(g._id, 'admin@test');
    const back = await fresh(u._id);
    assert.equal(back.verificationSubscription.source, 'paid');
    assert.equal(new Date(back.verificationSubscription.expiresAt).getTime(), paidUntil.getTime());
    assert.equal(back.verificationSubscription.autoRenew, true);
    assert.equal(isUserVerified(back), true);
  });

  it('refuses unknown emails, founders and bad lengths', async () => {
    await assert.rejects(badges.grant({ email: 'nobody@example.test', months: 1, by: 'x' }), /No MyArteLab account/);
    const founderEmail = [...require(path.join(SRC, 'utils/verificationHelper')).FOUNDER_EMAILS][0];
    await User.collection.insertOne({ email: founderEmail, firstName: 'F', role: 'creator', __v: 0 });
    await assert.rejects(badges.grant({ email: founderEmail, months: 1, by: 'x' }), /permanent badge/);
    const u = await makeUser();
    await assert.rejects(badges.grant({ email: u.email, months: 13, by: 'x' }), /1 to 12/);
  });
});

describe('Push notifications: only to devices that turned them on, never blocking', () => {
  const webpush = require('web-push');
  const push = require(path.join(SRC, 'services/pushService'));
  const PushSubscription = require(path.join(SRC, 'models/PushSubscription'));
  const Notification = require(path.join(SRC, 'models/Notification'));
  const realSend = webpush.sendNotification;
  let sent = [];
  let failWith = null;

  const pushApp = () => {
    const app = express();
    app.use(express.json());
    app.use('/api/push', require(path.join(SRC, 'routes/pushRoutes')));
    app.use('/api/messages', require(path.join(SRC, 'routes/messagesRoutes')));
    return app;
  };
  const sub = (n = 1) => ({ endpoint: `https://push.example.test/sub/${n}`, keys: { p256dh: 'BPk'.padEnd(87, 'x'), auth: 'a'.repeat(22) } });
  const waitFor = async (fn) => { for (let i = 0; i < 50 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); };

  before(() => {
    const k = webpush.generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = k.publicKey;
    process.env.VAPID_PRIVATE_KEY = k.privateKey;
    push._reset();
    webpush.sendNotification = async (s, data) => {
      if (failWith) { const e = new Error('gone'); e.statusCode = failWith; throw e; }
      sent.push({ endpoint: s.endpoint, data: JSON.parse(data) });
      return { statusCode: 201 };
    };
  });
  after(() => {
    webpush.sendNotification = realSend;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    push._reset();
  });
  beforeEach(async () => { sent = []; failWith = null; await PushSubscription.deleteMany({}); });

  it('serves the public key and saves, replaces and removes a device', async () => {
    const key = await request(pushApp()).get('/api/push/key');
    assert.equal(key.body.data.publicKey, process.env.VAPID_PUBLIC_KEY);

    const a = await makeUser();
    const b = await makeUser();
    currentUser = await User.findById(a._id);
    assert.equal((await request(pushApp()).post('/api/push/subscribe').send({ subscription: { endpoint: 'http://insecure' } })).status, 400);
    assert.equal((await request(pushApp()).post('/api/push/subscribe').send({ subscription: sub(1) })).status, 200);
    assert.equal(await PushSubscription.countDocuments({ user: a._id }), 1);

    // Someone else signs in on the same browser: the device moves to them.
    currentUser = await User.findById(b._id);
    await request(pushApp()).post('/api/push/subscribe').send({ subscription: sub(1) });
    assert.equal(await PushSubscription.countDocuments({ user: a._id }), 0);
    assert.equal(await PushSubscription.countDocuments({ user: b._id }), 1);

    // Only the owner can remove it.
    currentUser = await User.findById(a._id);
    await request(pushApp()).post('/api/push/unsubscribe').send({ endpoint: sub(1).endpoint });
    assert.equal(await PushSubscription.countDocuments(), 1);
    currentUser = await User.findById(b._id);
    await request(pushApp()).post('/api/push/unsubscribe').send({ endpoint: sub(1).endpoint });
    assert.equal(await PushSubscription.countDocuments(), 0);
  });

  it('a new notification is pushed to the recipient; edits are not pushed again', async () => {
    const u = await makeUser();
    const other = await makeUser();
    await push.subscribe(u._id, sub(2));
    await push.subscribe(other._id, sub(3));
    const n = await Notification.create({ recipient: u._id, type: 'booking_request', title: 'New booking request', message: 'Ada wants to book you', link: '/bookings?id=1' });
    await waitFor(() => sent.length > 0);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].endpoint, sub(2).endpoint);
    assert.deepEqual(sent[0].data, { title: 'New booking request', body: 'Ada wants to book you', url: '/bookings?id=1', tag: `n-${n._id}` });

    n.read = true;
    await n.save();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(sent.length, 1);
  });

  it('a direct message is pushed with the sender name and opens that chat', async () => {
    const a = await makeUser({ role: 'creator' });
    const b = await makeUser({ role: 'client' });
    await push.subscribe(b._id, sub(4));
    currentUser = await User.findById(a._id);
    const res = await request(pushApp()).post('/api/messages').send({ recipientId: String(b._id), content: 'Hey, are you free on Friday?' });
    assert.equal(res.status, 201);
    await waitFor(() => sent.length > 0);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].data.title, 'New message');
    assert.equal(sent[0].data.body, `${a.name || `${a.firstName} ${a.lastName}`}: Hey, are you free on Friday?`);
    assert.equal(sent[0].data.url, `/messages?user=${a._id}`);
  });

  it('forgets devices the browser dropped, ignores outside links, and is silent when not set up', async () => {
    const u = await makeUser();
    await push.subscribe(u._id, sub(5));
    failWith = 410;
    await push.sendToUser(u._id, { title: 'x', body: 'y' });
    assert.equal(await PushSubscription.countDocuments({ user: u._id }), 0);

    failWith = null;
    await push.subscribe(u._id, sub(6));
    await push.sendToUser(u._id, { title: 'x', body: 'y', url: 'https://evil.example' });
    assert.equal(sent[0].data.url, '/notifications');

    const pub = process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PUBLIC_KEY;
    push._reset();
    assert.deepEqual(await push.sendToUser(u._id, { title: 'x' }), { sent: 0 });
    currentUser = await User.findById(u._id);
    assert.equal((await request(pushApp()).post('/api/push/subscribe').send({ subscription: sub(7) })).status, 503);
    process.env.VAPID_PUBLIC_KEY = pub;
    push._reset();
  });
});

describe('Reshare: repost (undo) and quote, X style', () => {
  const Repost = require(path.join(SRC, 'models/Repost'));
  const Notification = require(path.join(SRC, 'models/Notification'));
  const app = () => {
    const a = express();
    a.use(express.json());
    a.use('/api/services', require(path.join(SRC, 'routes/servicesRoutes')));
    return a;
  };
  const postAs = async (user, body) => {
    currentUser = await User.findById(user._id);
    const res = await request(app()).post('/api/services').send(body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return String(res.body.data.service._id);
  };
  beforeEach(async () => { await Repost.deleteMany({}); });

  it('reposts once, undoes, counts, shows in the feed and on the reposter\'s profile', async () => {
    const author = await makeUser({ role: 'creator' });
    const fan = await makeUser({ role: 'creator' });
    const postId = await postAs(author, { description: 'Original work', images: [] });
    await postAs(fan, { description: 'Fan own post', images: [] });

    currentUser = await User.findById(fan._id);
    let r = await request(app()).post(`/api/services/${postId}/repost`);
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.data.isReposted, r.body.data.repostsCount], [true, 1]);
    assert.equal(await Notification.countDocuments({ recipient: author._id, type: 'post_repost' }), 1);

    const feed = await request(app()).get('/api/services/feed?tab=latest&limit=50');
    const items = feed.body.data.posts.filter((p) => String(p.serviceId) === postId);
    assert.equal(items.length, 1); // shown once: the newer repost
    const repost = items.find((p) => p.repostedBy);
    assert.equal(String(repost.repostedBy._id), String(fan._id));
    assert.ok(items.every((p) => p.repostsCount === 1 && p.isReposted === true));

    const profile = await request(app()).get(`/api/services/feed?creatorId=${fan._id}`);
    assert.equal(profile.body.data.posts.length, 2);
    assert.ok(profile.body.data.posts.some((p) => p.repostedBy && String(p.serviceId) === postId));

    r = await request(app()).post(`/api/services/${postId}/repost`);
    assert.deepEqual([r.body.data.isReposted, r.body.data.repostsCount], [false, 0]);
    assert.equal(await Repost.countDocuments(), 0);
    assert.equal((await request(app()).post('/api/services/aaaaaaaaaaaaaaaaaaaaaaaa/repost')).status, 404);
  });

  it('a quote is a post that embeds the original and counts as a reshare; deleted originals show as unavailable', async () => {
    const author = await makeUser({ role: 'creator' });
    const fan = await makeUser({ role: 'client' });
    const postId = await postAs(author, { description: 'Original work', images: [] });
    const quoteId = await postAs(fan, { description: 'This is great', quoteOf: postId });
    assert.equal(await Notification.countDocuments({ recipient: author._id, type: 'post_quote' }), 1);

    currentUser = await User.findById(fan._id);
    const one = await request(app()).get(`/api/services/${quoteId}`);
    assert.equal(one.body.data.post.description, 'This is great');
    assert.equal(String(one.body.data.post.quoted.serviceId), postId);
    assert.equal(one.body.data.post.quoted.description, 'Original work');
    const orig = await request(app()).get(`/api/services/${postId}`);
    assert.equal(orig.body.data.post.repostsCount, 1);

    assert.equal((await request(app()).post('/api/services').send({ description: 'x', quoteOf: 'aaaaaaaaaaaaaaaaaaaaaaaa' })).status, 404);

    currentUser = await User.findById(author._id);
    await request(app()).delete(`/api/services/${postId}`);
    currentUser = await User.findById(fan._id);
    const after = await request(app()).get(`/api/services/${quoteId}`);
    assert.equal(after.body.data.post.quoted, null);
  });
});

describe('A wallet the live Switch account does not know is retired and replaced, never used', () => {
  after(() => { switchService.skipWalletCheck = undefined; restoreStubs(); });

  it('replaces an unknown wallet once, keeps it on record, and never touches a known one', async () => {
    switchService.skipWalletCheck = false;
    const u = await makeUser();
    const shared = 'S'.repeat(44);
    await SwitchWallet.collection.insertOne({ user: u._id, switchWalletId: '1'.repeat(24), solanaAddress: shared, addresses: { SOLANA: shared }, status: 'active' });
    let created = 0;
    stub(switchService, 'getWallet', async (id) => {
      if (id === '1'.repeat(24)) { const e = new Error('Wallet not found'); e.status = 404; throw e; }
      return { id, address: { SOLANA: 'N'.repeat(44) } };
    });
    stub(switchService, 'createWallet', async () => { created++; return { id: '2'.repeat(24), name: 'UserX', address: { SOLANA: 'N'.repeat(44) } }; });

    const w = await switchService.liveWalletRecord(u._id, 'X');
    assert.equal(w.switchWalletId, '2'.repeat(24));
    assert.equal(w.solanaAddress, 'N'.repeat(44));
    assert.ok(w.liveVerifiedAt);
    assert.equal(w.retired.length, 1);
    assert.deepEqual([w.retired[0].switchWalletId, w.retired[0].solanaAddress], ['1'.repeat(24), shared]);

    // Confirmed: later calls don't ask Switch again or create anything.
    await switchService.liveWalletRecord(u._id, 'X');
    assert.equal(created, 1);

    // A network problem is not a verdict: the wallet is kept.
    const v = await makeUser();
    await SwitchWallet.collection.insertOne({ user: v._id, switchWalletId: '3'.repeat(24), solanaAddress: 'V'.repeat(44), status: 'active' });
    restoreStubs();
    stub(switchService, 'getWallet', async () => { throw new Error('socket hang up'); });
    stub(switchService, 'createWallet', async () => { created++; return {}; });
    const kept = await switchService.liveWalletRecord(v._id);
    assert.equal(kept.switchWalletId, '3'.repeat(24));
    assert.equal(created, 1);
    restoreStubs();
  });
});

describe('One address, one account', () => {
  it('refuses to save a new wallet whose address belongs to someone else', async () => {
    const a = await makeUser();
    const b = await makeUser();
    await SwitchWallet.collection.insertOne({ user: a._id, switchWalletId: '4'.repeat(24), solanaAddress: 'D'.repeat(44), status: 'active' });
    stub(switchService, 'createWallet', async () => ({ id: '5'.repeat(24), name: 'UserB', address: { SOLANA: 'D'.repeat(44) } }));
    await assert.rejects(switchService.getOrCreateUserWallet(b._id, 'B'), /already belongs to another account/);
    assert.equal(await SwitchWallet.countDocuments({ user: b._id }), 0);
    restoreStubs();
  });
});

describe('Hourly wallet health check', () => {
  after(() => { switchService.skipWalletCheck = undefined; restoreStubs(); });
  it('confirms known wallets and replaces unknown ones before anyone uses them', async () => {
    switchService.skipWalletCheck = false;
    await SwitchWallet.deleteMany({});
    const good = await makeUser();
    const bad = await makeUser();
    await SwitchWallet.collection.insertOne({ user: good._id, switchWalletId: '6'.repeat(24), solanaAddress: 'G'.repeat(44), status: 'active', createdAt: new Date() });
    await SwitchWallet.collection.insertOne({ user: bad._id, switchWalletId: '7'.repeat(24), solanaAddress: 'B'.repeat(44), status: 'active', createdAt: new Date() });
    stub(switchService, 'getWallet', async (id) => {
      if (id === '7'.repeat(24)) { const e = new Error('Wallet not found'); e.status = 404; throw e; }
      return { id, address: { SOLANA: 'G'.repeat(44) } };
    });
    stub(switchService, 'createWallet', async () => ({ id: '8'.repeat(24), name: 'UserB', address: { SOLANA: 'H'.repeat(44) } }));
    const r = await switchService.sweepUnverifiedWallets();
    assert.deepEqual([r.checked, r.confirmed, r.replaced, r.failed], [2, 1, 1, 0]);
    assert.ok((await SwitchWallet.findOne({ user: good._id })).liveVerifiedAt);
    const fixed = await SwitchWallet.findOne({ user: bad._id });
    assert.equal(fixed.solanaAddress, 'H'.repeat(44));
    assert.equal(fixed.retired[0].solanaAddress, 'B'.repeat(44));
    assert.equal((await switchService.sweepUnverifiedWallets()).checked, 0);
    restoreStubs();
  });
});

describe('Verified badge plans, auto-renew and grace', () => {
  const emailService = require(path.join(SRC, 'services/emailService'));
  const { isUserVerified, addMonthsOnDay, PLANS } = require(path.join(SRC, 'utils/verificationHelper'));
  let sent;
  beforeEach(() => {
    sent = [];
    settlementService.fixedNetworkFeeForTests = 0.1;
    stub(emailService, 'sendCustomEmail', async (m) => { sent.push(m); return { ok: true }; });
  });
  after(() => restoreStubs());
  const sub = async (id) => (await User.findById(id)).verificationSubscription;
  const setBadge = (id, s) => User.updateOne({ _id: id }, { $set: { isVerified: true, verificationSubscription: { active: true, source: 'paid', plan: 'monthly', ...s } } });
  const subjects = (re) => sent.filter((m) => re.test(m.subject)).length;

  it('plans: 1 month 1 USDC, 6 months 5.5 USDC (save 8%), 1 year 10 USDC (save 17%), charged exactly', async () => {
    assert.deepEqual(Object.values(PLANS).map((p) => [p.months, p.price, p.savePercent]), [[1, 1, 0], [6, 5.5, 8], [12, 10, 17]]);
    const u = await makeUser({ role: 'creator', balance: 12 });
    const r = await verificationService.subscribe(u._id, { plan: 'yearly' });
    assert.equal((await wallet(u._id)).balance, 2);
    const s1 = await sub(u._id);
    assert.equal(s1.plan, 'yearly');
    assert.equal(new Date(r.expiresAt).getTime(), addMonthsOnDay(s1.subscribedAt, 12, new Date(s1.subscribedAt).getUTCDate()).getTime());
    const vtx = await Transaction.findOne({ user: u._id, type: 'verification' });
    assert.deepEqual([vtx.amount, vtx.description], [10, 'Verified badge (1 year)']);
    const st = await Settlement.findOne({ ref: vtx._id });
    assert.deepEqual([st.amount, st.platformFee, st.networkFee], [10, 9.9, 0.1]);
    // Already paid a year ahead: no second payment.
    await assert.rejects(verificationService.subscribe(u._id, { plan: 'half_year' }), /change your plan/);
    await assert.rejects(verificationService.subscribe(u._id, { plan: 'weekly' }), /Choose a plan/);
    assert.equal((await wallet(u._id)).balance, 2);
    // Not enough for 6 months.
    const poor = await makeUser({ role: 'creator', balance: 5.4 });
    await assert.rejects(verificationService.subscribe(poor._id, { plan: 'half_year' }), /Add funds to continue/);
    assert.equal((await wallet(poor._id)).balance, 5.4);
  });

  it('cancel = auto-renew off: badge ends on its end date (no grace), never early; can be turned back on', async () => {
    const u = await makeUser({ role: 'creator', balance: 3 });
    const { expiresAt } = await verificationService.subscribe(u._id);
    await verificationService.cancel(u._id);
    const s1 = await sub(u._id);
    assert.equal(s1.active, true);
    assert.equal(s1.autoRenew, false);
    assert.equal(new Date(s1.expiresAt).getTime(), new Date(expiresAt).getTime());
    assert.equal(isUserVerified(await User.findById(u._id), new Date(new Date(expiresAt).getTime() - 1000)), true);
    assert.equal(isUserVerified(await User.findById(u._id), new Date(new Date(expiresAt).getTime() + 1000)), false);
    assert.equal((await verificationService.setAutoRenew(u._id, true)).autoRenew, true);
    assert.equal((await wallet(u._id)).balance, 2); // toggling never charges
    // Plan for next renewal: no charge now.
    assert.equal((await verificationService.setPlan(u._id, 'half_year')).plan, 'half_year');
    assert.equal((await wallet(u._id)).balance, 2);
  });

  it('renews once on the same day of the month with the chosen plan, and emails a receipt', async () => {
    const u = await makeUser({ role: 'creator', balance: 6.5 });
    const ends = new Date(Date.now() + 3 * 3600 * 1000);
    await setBadge(u._id, { expiresAt: ends, autoRenew: true, plan: 'half_year', renewDay: ends.getUTCDate() });
    await Promise.all([verificationService.processAutoRenewals(), verificationService.processAutoRenewals()]);
    await verificationService.processAutoRenewals();
    assert.equal((await wallet(u._id)).balance, 1);
    assert.equal(await Transaction.countDocuments({ user: u._id, type: 'verification' }), 1);
    assert.equal(new Date((await sub(u._id)).expiresAt).getTime(), addMonthsOnDay(ends, 6, ends.getUTCDate()).getTime());
    assert.equal(subjects(/renewed/), 1);
    await assert.rejects(verificationService.subscribe(u._id, { renewal: true, expectedExpiry: ends }), /Already renewed/);
  });

  it('a 31st subscriber renews on the 30th/28th but goes back to the 31st when the month has one', () => {
    const jan31 = new Date('2027-01-31T10:00:00Z');
    const feb = addMonthsOnDay(jan31, 1, 31);
    assert.equal(feb.toISOString(), '2027-02-28T10:00:00.000Z');
    assert.equal(addMonthsOnDay(feb, 1, 31).toISOString(), '2027-03-31T10:00:00.000Z');
  });

  it('due with too little money: one payment-failed email, badge quietly kept 2 days, then off', async () => {
    const u = await makeUser({ role: 'creator', balance: 0.5 });
    const ends = new Date(Date.now() + 3 * 3600 * 1000);
    await setBadge(u._id, { expiresAt: ends, autoRenew: true });
    await verificationService.processAutoRenewals(); // before the due date: silent
    assert.equal(sent.length, 0);

    // Due an hour ago.
    await User.updateOne({ _id: u._id }, { $set: { 'verificationSubscription.expiresAt': new Date(Date.now() - 3600e3) } });
    await verificationService.processAutoRenewals();
    await verificationService.processAutoRenewals();
    assert.equal(subjects(/didn't go through/), 1);
    await verificationService.syncExpiredSubscriptions();
    assert.equal(isUserVerified(await User.findById(u._id)), true); // grace: still on
    assert.equal((await User.findById(u._id)).isVerified, true);

    // Hourly retries in the grace days: no more emails (grace is silent).
    await verificationService.processAutoRenewals();
    assert.equal(sent.length, 1);
    assert.doesNotMatch(sent[0].html, /grace|until|by \d/i);

    // Grace over.
    await User.updateOne({ _id: u._id }, { $set: { 'verificationSubscription.expiresAt': new Date(Date.now() - 49 * 3600e3) } });
    await Promise.all([verificationService.syncExpiredSubscriptions(), verificationService.syncExpiredSubscriptions()]);
    const ended = await User.findById(u._id);
    assert.equal(ended.isVerified, false);
    assert.equal(ended.verificationSubscription.active, false);
    assert.equal(subjects(/has ended/), 1);
    assert.equal(await Transaction.countDocuments({ user: u._id, type: 'verification' }), 0);
    assert.equal((await wallet(u._id)).balance, 0.5);
  });

  it('funds added during grace: renews from the original end date, not from today', async () => {
    const u = await makeUser({ role: 'creator', balance: 2 });
    const ends = new Date(Date.now() - 20 * 3600e3);
    await setBadge(u._id, { expiresAt: ends, autoRenew: true, renewDay: ends.getUTCDate() });
    await verificationService.processAutoRenewals();
    assert.equal((await wallet(u._id)).balance, 1);
    assert.equal(new Date((await sub(u._id)).expiresAt).getTime(), addMonthsOnDay(ends, 1, ends.getUTCDate()).getTime());
  });

  it('auto-renew off: no charge, no grace, and a resubscribe email when it ends', async () => {
    const u = await makeUser({ role: 'creator', balance: 5 });
    await setBadge(u._id, { source: 'grant', expiresAt: new Date(Date.now() + 3600000), autoRenew: false });
    await verificationService.processAutoRenewals();
    assert.equal((await wallet(u._id)).balance, 5);
    await User.updateOne({ _id: u._id }, { $set: { 'verificationSubscription.expiresAt': new Date(Date.now() - 1000) } });
    await verificationService.syncExpiredSubscriptions();
    assert.equal((await User.findById(u._id)).isVerified, false);
    assert.equal(subjects(/has ended/), 1);
  });

  it('turning auto-renew off during grace ends the badge then', async () => {
    const u = await makeUser({ role: 'creator', balance: 0 });
    await setBadge(u._id, { expiresAt: new Date(Date.now() - 3600e3), autoRenew: true });
    const r = await verificationService.setAutoRenew(u._id, false);
    assert.equal(r.active, false);
    assert.equal((await User.findById(u._id)).isVerified, false);
  });
});

describe('Arrivals from your own wallet are never a deposit', () => {
  const solanaDepositService = require(path.join(SRC, 'services/solanaDepositService'));
  it('a transfer whose sender is the user\'s own address is not credited', async () => {
    const u = await makeUser({ balance: 0 });
    const addr = 'S'.repeat(44);
    await SwitchWallet.collection.insertOne({ user: u._id, switchWalletId: 'c'.repeat(24), solanaAddress: addr, liveVerifiedAt: new Date() });
    const r = await solanaDepositService.verifyAndCreditDeposit(u._id, 'x'.repeat(88), { amountUsdc: 3.6, fromAddress: addr, toAddress: addr });
    assert.equal(r.credited, false);
    assert.equal((await wallet(u._id)).balance, 0);
    assert.equal(await Transaction.countDocuments({ user: u._id, type: 'deposit' }), 0);
  });
});

describe('Clients: verified badge and a profile creators can trust', () => {
  const bcryptjs = require('bcryptjs');
  const projApp = () => { const a = express(); a.use(express.json()); a.use('/api/projects', require(path.join(SRC, 'routes/projects'))); return a; };
  const mkProject = (clientId, status, extra = {}) => Project.collection.insertOne({
    title: `Job ${status}`, description: 'A job', category: 'photography', clientId, status, visibility: 'public',
    budget: { min: 10, max: 20, currency: 'USDC' }, createdAt: new Date(), updatedAt: new Date(), ...extra
  });

  it('a client can buy the badge; opportunities and the client profile show it with their record, never their email', async () => {
    settlementService.fixedNetworkFeeForTests = 0.1;
    const client = await makeUser({ role: 'client', balance: 2 });
    await verificationService.subscribe(client._id);
    await mkProject(client._id, 'open');
    await mkProject(client._id, 'completed', { paymentStatus: 'released' });
    await mkProject(client._id, 'cancelled');

    const list = await request(projApp()).get('/api/projects');
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const mine = list.body.data.projects.find((p) => String(p.clientId?._id) === String(client._id));
    assert.equal(mine.clientId.isVerified, true);
    assert.deepEqual(mine.clientId.stats, { posted: 3, hired: 1 });
    assert.equal(mine.clientId.email, undefined);
    assert.equal(mine.clientId.verificationSubscription, undefined);

    const prof = await request(projApp()).get(`/api/projects/client/${client._id}`);
    assert.equal(prof.status, 200, JSON.stringify(prof.body));
    const d = prof.body.data;
    assert.equal(d.client.isVerified, true);
    assert.equal(d.client.email, undefined);
    assert.deepEqual(d.stats, { posted: 3, hired: 1, completed: 1, paymentsMade: 1, disputes: 0 });
    assert.equal(d.openOpportunities.length, 1);
    assert.equal((await request(projApp()).get('/api/projects/client/000000000000000000000000')).status, 404);
  });

  it('admin sees paid subscribers with plan, auto-renew, status and revenue', async () => {
    process.env.DASHBOARD_ADMIN_EMAILS = 'subs-owner@example.test';
    const app = express(); app.use(express.json()); app.use('/api/analystics', require(path.join(SRC, 'routes/dashboardRoutes')));
    await makeAdmin('subs-owner@example.test', 'pass-phrase-123', bcryptjs);
    const token = (await request(app).post('/api/analystics/login').send({ email: 'subs-owner@example.test', password: 'pass-phrase-123' })).body.data.token;
    const u = await makeUser({ role: 'creator', balance: 12 });
    await verificationService.subscribe(u._id, { plan: 'yearly' });
    await verificationService.setAutoRenew(u._id, false);
    const res = await request(app).get('/api/analystics/badges/subscribers').set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const row = res.body.data.subscribers.find((r) => String(r.id) === String(u._id));
    assert.deepEqual([row.plan, row.price, row.autoRenew, row.status, row.totalPaid], ['yearly', 10, false, 'ending', 10]);
    assert.ok(res.body.data.counts.byPlan.yearly >= 1);
    assert.ok(res.body.data.revenue.allTime >= 10);
    delete process.env.DASHBOARD_ADMIN_EMAILS;
  });
});
