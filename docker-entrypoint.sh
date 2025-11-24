#!/bin/sh
set -e

echo "🔌 Waiting for MySQL to be ready..."

# Wait for MySQL using Node.js script
if [ -f "wait-for-mysql.js" ]; then
  node wait-for-mysql.js || exit 1
else
  echo "⚠️  wait-for-mysql.js not found, skipping wait..."
fi

# Run database setup script if it exists
if [ -f "scripts/setupAdmin.js" ]; then
  echo "📦 Setting up database and admin user..."
  node scripts/setupAdmin.js || echo "⚠️  Setup script completed with warnings"
fi

echo "🚀 Starting backend server..."
exec "$@"

