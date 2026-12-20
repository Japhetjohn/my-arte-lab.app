class ErrorHandler extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }
}

const catchAsync = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

const sendErrorResponse = (err, res) => {
  // Upload limits (file too big, too many files) are the person's mistake, not a server error.
  if (err.name === 'MulterError') {
    err.statusCode = 400;
    err.isOperational = true;
    if (err.code === 'LIMIT_FILE_SIZE') err.message = 'This file is too big.';
    else if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') err.message = 'Too many files at once.';
  }
  const statusCode = err.statusCode || err.status || 500;
  const message = err.message || 'Internal Server Error';

  if (process.env.NODE_ENV === 'development') {
    res.status(statusCode).json({
      success: false,
      error: message,
      statusCode,
      stack: err.stack
    });
  } else {
    const isClientError = statusCode >= 400 && statusCode < 500;
    res.status(statusCode).json({
      success: false,
      error: (err.isOperational || isClientError) ? message : 'Something went wrong',
      statusCode
    });
  }
};

const errorMiddleware = async (err, req, res, next) => {
  console.error(' Error:', err);

  const statusCode = err.statusCode || err.status || 500;
  const isClientError = statusCode >= 400 && statusCode < 500;

  // Server errors are recorded for the analytics dashboard (grouped by route and message), not emailed.
  if (!isClientError) {
    try {
      const ErrorLog = require('../models/ErrorLog');
      const crypto = require('crypto');
      const path = String(req?.originalUrl || req?.url || '').split('?')[0]
        .replace(/[0-9a-f]{24}/gi, ':id').replace(/\b[0-9a-f-]{36}\b/gi, ':uuid').slice(0, 200);
      const message = String(err.message || 'Unknown error').slice(0, 500);
      const key = crypto.createHash('sha1').update(`${req?.method}|${path}|${message}`).digest('hex');
      const now = new Date();
      await ErrorLog.updateOne(
        { key },
        {
          $inc: { count: 1 },
          $set: { lastAt: now, statusCode, name: err.name, stack: String(err.stack || '').slice(0, 4000), ...(req?.user?._id ? { lastUser: req.user._id } : {}) },
          $setOnInsert: { key, message, method: req?.method, path, firstAt: now }
        },
        { upsert: true }
      );
    } catch (logError) {
      console.error('Failed to record server error:', logError.message);
    }
  }

  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map(e => e.message).join(', ');
    return sendErrorResponse(new ErrorHandler(message, 400), res);
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern)[0];
    const message = `${field} already exists`;
    return sendErrorResponse(new ErrorHandler(message, 400), res);
  }

  if (err.name === 'JsonWebTokenError') {
    return sendErrorResponse(new ErrorHandler('Invalid token', 401), res);
  }

  if (err.name === 'TokenExpiredError') {
    return sendErrorResponse(new ErrorHandler('Token expired', 401), res);
  }

  if (err.name === 'CastError') {
    return sendErrorResponse(new ErrorHandler('Invalid ID format', 400), res);
  }

  sendErrorResponse(err, res);
};

module.exports = {
  ErrorHandler,
  catchAsync,
  errorMiddleware
};
