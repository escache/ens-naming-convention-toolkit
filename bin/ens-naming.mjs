#!/usr/bin/env node

/**
 * ENS Naming Convention CLI Tool
 *
 * Unified CLI for managing contract naming conventions, subdomain generation,
 * and ENS metadata management across the Ethereum ecosystem.
 */

import { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import NamingValidator from './naming-validator.mjs';
import QAReportGenerator from './qa-report-generator.mjs';
import SchemaMigrator from './migrate-schema.mjs';
import {
  ENSNamingWizard,
  ENSNamingToolkit,
  loadCategoryRegistry,
  loadRootDomains,
} from '../src/core/ens-naming-toolkit.mjs';

const CATEGORY_REGISTRY = loadCategoryRegistry();
const ROOT_DOMAINS = loadRootDomains();

function collectMetadataFiles(target) {
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];

  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.json')) {
        files.push(fullPath);
      }
    }
  };
  walk(target);
  return files;
}

const program = new Command();

program.name('ens-naming').description('ENS Contract Naming Convention CLI Tool').version('2.0.0');

program
  .command('wizard')
  .description('Interactive wizard for guided contract naming')
  .option('--dry-run', 'Generate sample metadata without interactive prompts')
  .option('--org <org>', 'Organization name for dry run')
  .option('--protocol <protocol>', 'Protocol name for dry run')
  .option('--category <category>', 'Category for dry run')
  .option('--subcategory <subcategory>', 'Subcategory for dry run')
  .option('--role <role>', 'Role for dry run')
  .option('--version <version>', 'Version for dry run')
  .option('--chain-id <chainId>', 'Chain ID for dry run', (value) => parseInt(value, 10))
  .action(async (options) => {
    const wizard = new ENSNamingWizard();
    const result = await wizard.runWizard(options);

    if (options.dryRun) {
      console.log(JSON.stringify(result.metadata, null, 2));
    }
  });

program
  .command('suggest')
  .description('Generate subdomain suggestions for a protocol')
  .argument('<protocol>', 'Protocol name')
  .argument('<category>', `Category (${CATEGORY_REGISTRY.roots.join(', ')})`)
  .option('--org <org>', 'Organization name')
  .option('--subcategory <subcategory>', 'Subcategory')
  .option('--role <role>', 'Contract role')
  .option('--version <version>', 'Version', 'v1-0-0')
  .option('--chain-id <chainId>', 'Chain ID', '1')
  .option('--ens-root <ensRoot>', 'ENS root domain')
  .option('--include-proxy', 'Include proxy-related subdomain suggestions')
  .option('-o, --output <file>', 'Write suggestions JSON to file')
  .option('-v, --verbose', 'Show detailed output')
  .action((protocol, category, options) => {
    const toolkit = new ENSNamingToolkit();
    const result = toolkit.suggestSubdomains(protocol, category, {
      org: options.org,
      subcategory: options.subcategory,
      role: options.role,
      version: options.version,
      chainId: parseInt(options.chainId, 10),
      ensRoot: options.ensRoot,
      includeProxy: options.includeProxy,
    });

    console.log(toolkit.formatSuggestionsOutput(protocol, category, result, options));

    if (options.output) {
      fs.writeFileSync(options.output, JSON.stringify(result, null, 2));
      console.log(`\nSuggestions saved to ${options.output}`);
    }
  });

program
  .command('validate-name')
  .description('Validate naming convention compliance')
  .argument('<domain>', 'Domain name to validate')
  .argument('<category>', `Category (${CATEGORY_REGISTRY.roots.join(', ')})`)
  .option('--strict', 'Enable strict validation')
  .option('--metadata <file>', 'Load metadata from JSON file')
  .action(async (domain, category, options) => {
    const validator = new NamingValidator();
    const metadata = options.metadata
      ? JSON.parse(fs.readFileSync(options.metadata, 'utf8'))
      : null;

    const result = await validator.validateDomain(domain, category, {
      strict: options.strict,
      metadata,
      includeQA: true,
    });

    console.log(validator.generateReport(result));

    if (!result.isValid) {
      process.exit(1);
    }
  });

program
  .command('generate-metadata')
  .description('Generate metadata template for a contract')
  .argument('<org>', 'Organization name')
  .argument('<protocol>', 'Protocol name')
  .argument('<category>', 'Category')
  .argument('<role>', 'Contract role')
  .argument('<version>', 'Version')
  .argument('<chainId>', 'Chain ID')
  .option('--subcategory <subcategory>', 'Subcategory')
  .option('--variant <variant>', 'Variant')
  .option('--ens-root <ensRoot>', 'ENS root domain')
  .option('--include-proxy', 'Include proxy-related subdomain suggestions')
  .option('-o, --output <file>', 'Output file for metadata')
  .action((org, protocol, category, role, version, chainId, options) => {
    const toolkit = new ENSNamingToolkit();
    const answers = {
      org,
      protocol,
      category,
      subcategory: options.subcategory || null,
      role,
      version,
      chainId: parseInt(chainId, 10),
      variant: options.variant || null,
      ensRoot: options.ensRoot || null,
    };

    const suggestions = toolkit.generateSubdomainSuggestions(answers, {
      includeProxy: options.includeProxy,
    });
    const metadata = toolkit.generateMetadata(answers, suggestions);
    const output = JSON.stringify(metadata, null, 2);

    if (options.output) {
      fs.writeFileSync(options.output, output);
      console.log(`Metadata saved to ${options.output}`);
    } else {
      console.log(`\nGenerated Metadata Template:`);
      console.log('='.repeat(30));
      console.log(output);
    }
  });

program
  .command('register')
  .description('Generate registration script for a protocol')
  .argument('<metadata-file>', 'Metadata JSON file')
  .option('-o, --output <file>', 'Output file for script')
  .option('--dry-run', 'Print script without writing to disk')
  .action((metadataFile, options) => {
    try {
      const metadata = JSON.parse(fs.readFileSync(metadataFile, 'utf8'));
      const toolkit = new ENSNamingToolkit();
      const { scriptContent, outputPath } = toolkit.generateRegistrationScript(metadata, {
        output: options.output,
        dryRun: options.dryRun,
      });

      console.log(`\nGenerated Registration Script:`);
      console.log('='.repeat(35));
      console.log(scriptContent);

      if (outputPath) {
        console.log(`\nScript saved to ${outputPath}`);
      }
    } catch (error) {
      console.error(`Failed to generate registration script: ${error.message}`);
      process.exit(1);
    }
  });

program
  .command('qa-report')
  .description('Generate QA compliance report')
  .argument('<file|directory>', 'Metadata file or directory')
  .option('--strict', 'Enable strict validation')
  .option('--format <type>', 'Output format (markdown, json)', 'markdown')
  .option('--output <file>', 'Output file path')
  .action(async (target, options) => {
    const generator = new QAReportGenerator();

    try {
      const stat = fs.statSync(target);
      let report;

      if (stat.isDirectory()) {
        report = await generator.generateBatchReport(target, options);
      } else {
        report = await generator.generateReport(target, options);
      }

      const outputContent =
        options.format === 'json'
          ? generator.generateJSONReport(report)
          : generator.generateMarkdownReport(report);

      if (options.output) {
        fs.writeFileSync(options.output, outputContent);
        console.log(`Report written to: ${options.output}`);
      } else {
        console.log(outputContent);
      }
    } catch (error) {
      console.error(`Failed to generate report: ${error.message}`);
      process.exit(1);
    }
  });

program
  .command('migrate')
  .description('Migrate metadata from old schema to new schema')
  .argument('<file|directory>', 'Metadata file or directory to migrate')
  .option('--in-place', 'Modify files in place')
  .option('--dry-run', 'Show what would be migrated without making changes')
  .action(async (target, options) => {
    const migrator = new SchemaMigrator();

    try {
      const stat = fs.statSync(target);
      let results;

      if (stat.isDirectory()) {
        results = migrator.migrateDirectory(target, {
          dryRun: options.dryRun,
          inPlace: options.inPlace,
        });
      } else {
        const result = migrator.migrateFile(target, {
          dryRun: options.dryRun,
          inPlace: options.inPlace,
        });
        results = [result];
      }

      const report = migrator.generateReport(results);

      console.log('\nMigration Report:');
      console.log('═'.repeat(20));
      console.log(`Total files: ${report.summary.total}`);
      console.log(`Successful: ${report.summary.successful}`);
      console.log(`Errors: ${report.summary.errors}`);

      if (options.dryRun) {
        console.log('\nDry run completed. Use --in-place to apply changes.');
      } else {
        console.log(`\nMigration completed. ${migrator.migrations} files migrated.`);
      }
    } catch (error) {
      console.error(`Migration failed: ${error.message}`);
      process.exit(1);
    }
  });

program
  .command('check')
  .description('Check metadata compliance against all standards')
  .argument('<file|directory>', 'Metadata file or directory to check')
  .option('--strict', 'Enable strict validation')
  .action(async (target, options) => {
    const validator = new NamingValidator();
    const files = collectMetadataFiles(target);
    let failures = 0;

    for (const file of files) {
      const metadata = JSON.parse(fs.readFileSync(file, 'utf8'));
      const domain = metadata.ensRoot || `${metadata.protocol}.${metadata.category}.cns.eth`;
      const category = metadata.category || metadata.domain;

      const result = await validator.validateDomain(domain, category, {
        strict: options.strict,
        metadata,
        includeQA: true,
      });

      console.log(`\nFile: ${file}`);
      console.log(validator.generateReport(result));

      if (!result.isValid) {
        failures += 1;
      }
    }

    if (failures > 0) {
      process.exit(1);
    }
  });

program
  .command('categories')
  .description('List available categories and their conventions')
  .option('--subcategories', 'Show subcategories for each category')
  .action((options) => {
    const toolkit = new ENSNamingToolkit();
    const categories = toolkit.listCategories({ subcategories: options.subcategories !== false });

    console.log(`\nAvailable Categories:`);
    console.log('='.repeat(25));

    categories.forEach(({ category, subcategories }) => {
      console.log(`\n${category.toUpperCase()}`);
      console.log('-'.repeat(20));

      if (subcategories?.length) {
        console.log('Subcategories:');
        subcategories.forEach((subcategory) => console.log(`  • ${subcategory}`));
      }
    });

    console.log('\nRoot domains:');
    ROOT_DOMAINS.roots.forEach((root) => console.log(`  • ${root}`));
  });

export { ENSNamingWizard, ENSNamingToolkit, CATEGORY_REGISTRY, ROOT_DOMAINS };
export default ENSNamingWizard;

program.parse();
