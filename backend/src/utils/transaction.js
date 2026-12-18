const mongoose = require('mongoose');

function areTransactionsSupported() {
  try {
    const client = mongoose.connection?.getClient ? mongoose.connection.getClient() : mongoose.connection?.client;
    const description = client?.topology?.description;
    if (!description) return null;
    if (description.setName) return true;
    if (description.type === 'Single' && !description.setName) return false;
    if (['ReplicaSetWithPrimary', 'ReplicaSetNoPrimary', 'Sharded'].includes(description.type)) {
      return true;
    }
  } catch {
    // ignore
  }
  return null;
}

async function runInTransaction(fn) {
  if (areTransactionsSupported() === false) {
    return fn(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    if (
      err?.code === 20 ||
      err?.codeName === 'IllegalOperation' ||
      (typeof err?.message === 'string' && err.message.includes('replica set member'))
    ) {
      return fn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

async function withSession(externalSession, work) {
  if (externalSession) return work(externalSession);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = { runInTransaction, withSession };
